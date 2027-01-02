#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
TEST_PATH="$(mktemp -d "${TMPDIR:-/tmp}/tusovka-live.XXXXXXXX")"
TEST_PATH=$(cd "$TEST_PATH" && pwd -P)
export TEST_PATH
trap 'case "$TEST_PATH" in */tusovka-live.????????) rm -r -- "$TEST_PATH";; esac' EXIT
node reg/build.mjs
node reg/tests/documents.mjs
node reg/tests/public-fields.mjs
node reg/tests/domains.mjs
node reg/tests/city.mjs
node reg/tests/school.mjs
node reg/tests/events.mjs
node reg/tests/access-refresh.mjs
node reg/tests/profile-meetings.mjs
node reg/tests/pwa.mjs
node reg/tests/push-client.mjs
node reg/tests/interface.mjs
node reg/tests/telegram-ui.mjs
node reg/tests/telegram-badge.mjs
node reg/tests/monitor.mjs
node reg/tests/release-ready.mjs
for f in reg/php/*.php reg/receiver.php reg/rehearse.php .data/reg/web/live.php; do php -l "$f" >/dev/null; done
for t in release-assets code-email domains edit owner-email board portraits participants participation-limits contacts telegram telegram-poll rendezvous notices web-push rate receiver consent signatures personal moderation casework incidents security retention deletion-log backup remote-backup recovery watchdog; do
    php -d disable_functions=mail,curl_exec,exec,system,shell_exec,passthru,proc_open,popen "reg/tests/$t.php"
done
