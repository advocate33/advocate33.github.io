#!/usr/bin/env bash
# publish.sh <calendar.json> <папка клона сайта> — кладёт проверенный календарь в dist/calendar.json и отправляет в main.
# Меняется только этот файл. Отказ: файл не прошёл check_file.mjs или в коммит попало что-то ещё. Ключей не нужно: право записи — у самого задания.
set -euo pipefail
NEW="$1"; SITE="$2"; HERE="$(dirname "$0")"
out() { if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$1" >> "$GITHUB_OUTPUT"; fi; echo "$1"; }
for attempt in 1 2 3; do
  git -C "$SITE" fetch -q --depth 1 origin main
  git -C "$SITE" checkout -q --detach FETCH_HEAD
  YEARS="$(node "$HERE/check_file.mjs" "$SITE/dist/calendar.json" "$NEW")"
  cp "$NEW" "$SITE/dist/calendar.json"
  git -C "$SITE" add dist/calendar.json
  if git -C "$SITE" diff --cached --quiet; then out "published=same"; exit 0; fi
  [ "$(git -C "$SITE" diff --cached --name-only)" = "dist/calendar.json" ] || { echo "СТОП: в коммите не только календарь" >&2; exit 1; }
  git -C "$SITE" -c user.name="CRM prodcal" -c user.email="prodcal@users.noreply.github.com" commit -q -m "dist: производственный календарь — ${YEARS} (сверено xmlcalendar и isdayoff.ru, ст. 112 ТК РФ)"
  # без --force: если сайт за это время обновили, попытка повторяется от свежего состояния
  if git -C "$SITE" push -q origin HEAD:main; then out "published=yes"; exit 0; fi
  echo "сайт обновился во время публикации — попытка $attempt" >&2; sleep "${RETRY_SLEEP:-20}"
done
echo "СТОП: календарь не опубликован после трёх попыток" >&2; exit 1
