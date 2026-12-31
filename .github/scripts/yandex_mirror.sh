#!/usr/bin/env bash
# Зеркало сайта advocate33.github.io в бакет Яндекс Облака (Object Storage).
# Запускается заданием .github/workflows/yandex-mirror.yml. На компьютере — только --plan (в сеть не ходит) и --verify (только читает).
#
#   yandex_mirror.sh --plan <папка сайта>       показать, что и как будет залито
#   yandex_mirror.sh --check-auth               один запрос к бакету с выданным доступом; ничего не меняет
#   yandex_mirror.sh --upload <папка сайта>     залить изменившееся и сверить всё
#   yandex_mirror.sh --verify <папка сайта>     только сверить то, что отдаёт бакет, с папкой сайта
#
# Переменные:
#   MIRROR_BUCKET     имя бакета (обязательно для всего, кроме --plan)
#   MIRROR_ENDPOINT   адрес хранилища, по умолчанию https://storage.yandexcloud.net
#   MIRROR_GZIP       1 (по умолчанию) — большие .html заливаются сжатыми с Content-Encoding: gzip; 0 — как есть
#   MIRROR_FORCE      1 — залить все файлы заново, даже те, что в бакете уже такие же; по умолчанию 0
#   YC_IAM_TOKEN      доступ: IAM-токен сервисного аккаунта (основной способ)
#   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY   доступ: статический ключ (запасной способ, только по слову владельца)
#
# Правила:
#   - берётся только то, что записано в git (HEAD), побайтно; файлы и папки с точкой в начале имени и папка video/ не заливаются;
#   - из бакета ничего не удаляется;
#   - dist/apps.json, dist/version.json и все sw.js заливаются последними — после файлов, на которые они ссылаются;
#   - неизвестное расширение — остановка до заливки: файл без типа содержимого в бакет не попадает;
#   - после заливки каждый файл скачивается так, как его получит человек, и сверяется по SHA-256, типу и сроку кэша.
set -euo pipefail

ENDPOINT="${MIRROR_ENDPOINT:-https://storage.yandexcloud.net}"
BUCKET="${MIRROR_BUCKET:-}"
GZIP_ON="${MIRROR_GZIP:-1}"
FORCE="${MIRROR_FORCE:-0}"
VERIFY_PAUSE="${MIRROR_VERIFY_PAUSE:-10}"
GZIP_MIN=65536
CURL_NET=(--connect-timeout 30 --max-time 900 --retry 3 --retry-delay 2)
SITE=""
TMP=""
WHY=""
KEYS=()
BAD=()
N_PUT=0
N_SAME=0
B_PUT=0

die() { printf 'СТОП: %s\n' "$*" >&2; exit 1; }
cleanup() { if [[ -n "$TMP" && -d "$TMP" ]]; then rm -rf "$TMP"; fi; }
trap cleanup EXIT

# тип содержимого по расширению — как отдаёт GitHub Pages; пустая строка — расширение неизвестно
ctype_of() {
  local f="${1##*/}" e=""
  case "$f" in *.*) e="${f##*.}" ;; esac
  case "${e,,}" in
    html) echo 'text/html; charset=utf-8' ;;
    js) echo 'application/javascript; charset=utf-8' ;;
    mjs) echo 'text/javascript; charset=utf-8' ;;
    json) echo 'application/json; charset=utf-8' ;;
    md) echo 'text/markdown; charset=utf-8' ;;
    txt) echo 'text/plain; charset=utf-8' ;;
    css) echo 'text/css; charset=utf-8' ;;
    svg) echo 'image/svg+xml' ;;
    png) echo 'image/png' ;;
    jpg|jpeg) echo 'image/jpeg' ;;
    webp) echo 'image/webp' ;;
    ico) echo 'image/x-icon' ;;
    pdf) echo 'application/pdf' ;;
    apk) echo 'application/vnd.android.package-archive' ;;
    exe) echo 'application/octet-stream' ;;
    zip) echo 'application/zip' ;;
    webmanifest) echo 'application/manifest+json' ;;
    *) echo '' ;;
  esac
}

# срок хранения в кэше браузера: программа, служебные файлы и описания версий — всегда с проверкой свежести
cc_of() {
  case "${1##*/}" in
    sw.js|*.html|*.json) echo 'no-cache' ;;
    *) echo 'max-age=600' ;;
  esac
}

# очередь заливки: 1 — обычные файлы; 2…4 — последними и именно в этом порядке
rank_of() {
  case "$1" in
    dist/apps.json) echo 2 ;;
    dist/version.json) echo 3 ;;
    sw.js|*/sw.js) echo 4 ;;
    *) echo 1 ;;
  esac
}

size_of() { git -C "$SITE" cat-file -s "HEAD:$1"; }

gz_of() {
  if [[ "$GZIP_ON" == 1 && "${1,,}" == *.html && "$2" -ge "$GZIP_MIN" ]]; then echo gzip; else echo '-'; fi
}

# ключ → часть адреса: всё, кроме латиницы, цифр и - . _ ~ /, записывается как %XX (побайтно, UTF-8)
enc() {
  local hex out="" i b ch
  hex=$(printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n')
  for (( i = 0; i < ${#hex}; i += 2 )); do
    b="${hex:i:2}"
    case "$b" in
      2d|2e|2f|5f|7e|3[0-9]|4[1-9a-f]|5[0-9a]|6[1-9a-f]|7[0-9a]) printf -v ch "\\x$b"; out+="$ch" ;;
      *) out+="%${b^^}" ;;
    esac
  done
  printf '%s' "$out"
}

# список ключей из git (HEAD) в порядке заливки
load_keys() {
  local entry meta key mode type line
  local -a rows=()
  [[ -n "$SITE" ]] || die "не указана папка сайта"
  git -C "$SITE" rev-parse --verify --quiet HEAD >/dev/null || die "папка сайта не репозиторий git: $SITE"
  while IFS= read -r -d '' entry; do
    meta="${entry%%$'\t'*}"; key="${entry#*$'\t'}"
    mode="${meta%% *}"; type="${meta#* }"; type="${type%% *}"
    case "/$key" in */.*) continue ;; esac
    # ролики (O-529) раздаёт только GitHub Pages: в бакете за их скачивание платил бы владелец
    case "$key" in video/*) continue ;; esac
    [[ "$type" == blob && "$mode" != 120000 ]] || die "не обычный файл (ссылка или вложенный репозиторий): $key"
    case "$key" in *$'\n'*|*$'\t'*) die "в имени файла перевод строки или табуляция: $key" ;; esac
    rows+=("$(rank_of "$key")"$'\t'"$key")
  done < <(git -C "$SITE" ls-tree -r -z HEAD)
  [[ ${#rows[@]} -gt 0 ]] || die "в папке сайта нет файлов"
  KEYS=()
  while IFS= read -r line; do KEYS+=("${line#*$'\t'}"); done < <(printf '%s\n' "${rows[@]}" | LC_ALL=C sort -t $'\t' -k1,1n -k2,2)
}

# остановка до любой заливки: неизвестное расширение или папка, не похожая на сайт программы
check_keys() {
  local key need found
  local -a unknown=()
  for key in "${KEYS[@]}"; do
    [[ -n "$(ctype_of "$key")" ]] || unknown+=("$key")
  done
  if [[ ${#unknown[@]} -gt 0 ]]; then
    printf 'неизвестное расширение: %s\n' "${unknown[@]}" >&2
    die "добавьте расширение в ctype_of — без типа содержимого файл не заливается"
  fi
  # MIRROR_NEED — другой набор обязательных файлов (сайт sanegor.ru, задание sanegor-site); по умолчанию — сайт программы
  for need in ${MIRROR_NEED:-index.html sw.js dist/version.json}; do
    found=0
    for key in "${KEYS[@]}"; do if [[ "$key" == "$need" ]]; then found=1; break; fi; done
    [[ "$found" == 1 ]] || die "это не папка сайта программы: нет файла $need"
  done
}

plan() {
  local key size total=0 n=0
  printf '%3s  %s  %-4s  %-11s  %-40s  %9s  %s\n' 'N' 'оч' 'сжат' 'кэш' 'тип' 'байт' 'ключ'
  for key in "${KEYS[@]}"; do
    n=$((n + 1)); size=$(size_of "$key"); total=$((total + size))
    printf '%3d  %s   %-4s  %-11s  %-40s  %9d  %s\n' "$n" "$(rank_of "$key")" "$(gz_of "$key" "$size")" "$(cc_of "$key")" "$(ctype_of "$key")" "$size" "$key"
  done
  printf 'ПЛАН: файлов %d, байт %d, коммит %s\n' "$n" "$total" "$(git -C "$SITE" rev-parse --short HEAD)"
}

# доступ кладётся в файл настроек curl, а не в командную строку
auth_setup() {
  local ok='^[A-Za-z0-9._~+/=-]+$'
  if [[ -n "${YC_IAM_TOKEN:-}" ]]; then
    [[ "$YC_IAM_TOKEN" =~ $ok ]] || die "в токене доступа недопустимые знаки"
    printf 'header = "Authorization: Bearer %s"\n' "$YC_IAM_TOKEN" > "$TMP/auth.cfg"
  elif [[ -n "${AWS_ACCESS_KEY_ID:-}" && -n "${AWS_SECRET_ACCESS_KEY:-}" ]]; then
    [[ "$AWS_ACCESS_KEY_ID" =~ $ok && "$AWS_SECRET_ACCESS_KEY" =~ $ok ]] || die "в ключе доступа недопустимые знаки"
    printf 'user = "%s:%s"\naws-sigv4 = "aws:amz:ru-central1:s3"\n' "$AWS_ACCESS_KEY_ID" "$AWS_SECRET_ACCESS_KEY" > "$TMP/auth.cfg"
  else
    die "нет доступа: не задан YC_IAM_TOKEN (запасной способ — AWS_ACCESS_KEY_ID и AWS_SECRET_ACCESS_KEY)"
  fi
}

# значение заголовка ответа (последнее вхождение), имя — без учёта регистра
hval() {
  tr -d '\r' < "$TMP/hdr" | awk -v n="$1" '{ i = index($0, ":"); if (i > 0 && tolower(substr($0, 1, i - 1)) == tolower(n)) v = substr($0, i + 1) } END { sub(/^[ \t]+/, "", v); print v }'
}
norm() { printf '%s' "$1" | tr 'A-Z' 'a-z' | tr -d ' \t'; }

# 0 — в бакете уже лежит то же самое: содержимое (по MD5 в ETag), тип, срок кэша и признак сжатия
same_in_bucket() {
  local key="$1" up="$2" gz="$3" code etag md5
  code=$(curl -sS "${CURL_NET[@]}" -I -D "$TMP/hdr" -o "$TMP/skip" -w '%{http_code}' "$ENDPOINT/$BUCKET/$(enc "$key")") || return 1
  [[ "$code" == 200 ]] || return 1
  etag=$(hval etag) || return 1
  etag="${etag//\"/}"
  md5=$(md5sum < "$up" | cut -d' ' -f1) || return 1
  [[ -n "$md5" && "${etag,,}" == "$md5" ]] || return 1
  [[ "$(norm "$(hval content-type)")" == "$(norm "$(ctype_of "$key")")" ]] || return 1
  [[ "$(norm "$(hval cache-control)")" == "$(norm "$(cc_of "$key")")" ]] || return 1
  if [[ "$gz" == gzip ]]; then
    [[ "$(norm "$(hval content-encoding)")" == gzip ]] || return 1
  else
    [[ -z "$(hval content-encoding)" ]] || return 1
  fi
  return 0
}

put_one() {
  local key="$1" size ctype cc gz up code
  local -a hdr
  size=$(size_of "$key"); ctype=$(ctype_of "$key"); cc=$(cc_of "$key"); gz=$(gz_of "$key" "$size")
  git -C "$SITE" cat-file blob "HEAD:$key" > "$TMP/src"
  up="$TMP/src"
  hdr=(-H "Content-Type: $ctype" -H "Cache-Control: $cc")
  if [[ "$gz" == gzip ]]; then
    gzip -9 -n -c "$TMP/src" > "$TMP/src.gz"
    up="$TMP/src.gz"; hdr+=(-H "Content-Encoding: gzip")
  fi
  if [[ "$FORCE" != 1 ]] && same_in_bucket "$key" "$up" "$gz"; then
    N_SAME=$((N_SAME + 1))
    return 0
  fi
  code=$(curl -sS "${CURL_NET[@]}" -o "$TMP/resp" -w '%{http_code}' -K "$TMP/auth.cfg" "${hdr[@]}" \
    --upload-file "$up" "$ENDPOINT/$BUCKET/$(enc "$key")") || code="000"
  if [[ "$code" != 200 ]]; then
    if [[ -s "$TMP/resp" ]]; then head -c 2000 "$TMP/resp" >&2; printf '\n' >&2; fi
    die "заливка $key: ответ $code"
  fi
  N_PUT=$((N_PUT + 1)); B_PUT=$((B_PUT + $(wc -c < "$up")))
  printf 'залито: %s\n' "$key"
}

# сверка без доступа — так, как файл получит любой человек: содержимое, тип, срок кэша, признак сжатия
verify_one() {
  local key="$1" want got code size
  WHY=""
  want=$(git -C "$SITE" cat-file blob "HEAD:$key" | sha256sum | cut -d' ' -f1) || { WHY="не прочитан из репозитория"; return 1; }
  code=$(curl -sS "${CURL_NET[@]}" --compressed -D "$TMP/hdr" -o "$TMP/got" -w '%{http_code}' \
    "$ENDPOINT/$BUCKET/$(enc "$key")") || code="000"
  [[ "$code" == 200 ]] || { WHY="ответ $code"; return 1; }
  got=$(sha256sum < "$TMP/got" | cut -d' ' -f1) || { WHY="не посчитана сумма ответа"; return 1; }
  [[ "$got" == "$want" ]] || { WHY="содержимое отличается от репозитория"; return 1; }
  [[ "$(norm "$(hval content-type)")" == "$(norm "$(ctype_of "$key")")" ]] || { WHY="тип «$(hval content-type)», нужен «$(ctype_of "$key")»"; return 1; }
  [[ "$(norm "$(hval cache-control)")" == "$(norm "$(cc_of "$key")")" ]] || { WHY="кэш «$(hval cache-control)», нужен «$(cc_of "$key")»"; return 1; }
  size=$(size_of "$key") || { WHY="не прочитан размер"; return 1; }
  if [[ "$(gz_of "$key" "$size")" == gzip && "$(norm "$(hval content-encoding)")" != gzip ]]; then
    WHY="нет Content-Encoding: gzip"; return 1
  fi
  return 0
}

# до трёх проходов: расхождение сразу после заливки может быть задержкой хранилища, а не ошибкой
verify_all() {
  local key round
  local -a todo=("${KEYS[@]}") again=()
  for round in 1 2 3; do
    BAD=(); again=()
    for key in "${todo[@]}"; do
      if ! verify_one "$key"; then BAD+=("$key: $WHY"); again+=("$key"); fi
    done
    [[ ${#again[@]} -gt 0 ]] || break
    if [[ "$round" -lt 3 ]]; then
      printf 'сверка, проход %d: расхождений %d — повтор через %s с\n' "$round" "${#again[@]}" "$VERIFY_PAUSE" >&2
      sleep "$VERIFY_PAUSE"
      todo=("${again[@]}")
    fi
  done
  if [[ ${#BAD[@]} -gt 0 ]]; then
    printf 'расхождение: %s\n' "${BAD[@]}" >&2
    die "сверка не сошлась: расхождений ${#BAD[@]} из ${#KEYS[@]}"
  fi
  printf 'СВЕРЕНО: файлов %d, расхождений 0, коммит %s\n' "${#KEYS[@]}" "$(git -C "$SITE" rev-parse --short HEAD)"
}

need_bucket() { [[ -n "$BUCKET" ]] || die "не задан MIRROR_BUCKET"; }

MODE="${1:-}"
SITE="${2:-}"
TMP=$(mktemp -d)

case "$MODE" in
  --plan)
    load_keys; check_keys; plan
    ;;
  --check-auth)
    need_bucket; auth_setup
    code=$(curl -sS "${CURL_NET[@]}" -o "$TMP/resp" -w '%{http_code}' -K "$TMP/auth.cfg" "$ENDPOINT/$BUCKET?list-type=2&max-keys=1") || code="000"
    if [[ "$code" != 200 ]]; then
      if [[ -s "$TMP/resp" ]]; then head -c 2000 "$TMP/resp" >&2; printf '\n' >&2; fi
      die "хранилище не приняло доступ к бакету $BUCKET: ответ $code"
    fi
    printf 'ДОСТУП ЕСТЬ: хранилище приняло выданный доступ, бакет %s отвечает 200 (право на запись проверяет первая заливка)\n' "$BUCKET"
    ;;
  --upload)
    need_bucket; load_keys; check_keys; auth_setup
    for key in "${KEYS[@]}"; do put_one "$key"; done
    printf 'ЗАЛИТО: файлов %d, без изменений %d, передано байт %d\n' "$N_PUT" "$N_SAME" "$B_PUT"
    verify_all
    ;;
  --verify)
    need_bucket; load_keys; check_keys
    verify_all
    ;;
  *)
    die "режим не указан: --plan <папка> | --check-auth | --upload <папка> | --verify <папка>"
    ;;
esac
