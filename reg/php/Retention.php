<?php
declare(strict_types=1);

// Задание работает без запроса посетителя. Публичная проверка только читает признак свежести.
final class Retention {
    private const DAY=86400;
    private const BATCH=40;

    private static function last(PDO $db):int {
        if (!$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_cleanup'")->fetchColumn()) return 0;
        return (int)$db->query('SELECT max(checked) FROM tvs_cleanup')->fetchColumn();
    }

    public static function contactsReady(PDO $db,int $now):bool {
        if (!$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_contact_cleanup'")->fetchColumn()) return false;
        $when=(int)$db->query('SELECT checked FROM tvs_contact_cleanup WHERE id=1')->fetchColumn();
        return $when>0&&$when<=$now&&$now-$when<900;
    }

    // Выполняем также на копии перед восстановлением. Блокировки защищают закрытые детали встречи.
    private static function retireContacts(PDO $db,array $tables,int $now,bool $archive):void {
        $held=' WHERE NOT EXISTS (SELECT 1 FROM tvs_board_reports r WHERE r.meeting_id=';
        foreach (['tvs_contact_access','tvs_telegram_challenges','tvs_phone_challenges','tvs_phone_sends',
            'tvs_contact_visibility','tvs_meeting_contacts','tvs_board_contacts','tvs_telegram_links',
            'tvs_private_contacts','tvs_profile_phones'] as $table) {
            if (!isset($tables[$table])) continue;
            $where=in_array($table,['tvs_meeting_contacts','tvs_board_contacts'],true)?$held.$table.'.meeting_id)':'';
            $columns=$db->query("SELECT name FROM pragma_table_info('$table')")->fetchAll(PDO::FETCH_COLUMN);
            if (in_array($table,['tvs_contact_access','tvs_contact_visibility'],true)&&isset($tables['tvs_private_contacts'])&&
                $db->query("SELECT 1 FROM pragma_table_info('tvs_private_contacts') WHERE name='revision'")->fetchColumn()) continue;
            if (in_array('consent',$columns,true)&&in_array($table,['tvs_telegram_links','tvs_telegram_challenges','tvs_meeting_contacts','tvs_private_contacts'],true)) {
                $where.=($where?' AND ':' WHERE ').'consent IS NOT '.$db->quote(Accounts::CONTACTS);
                if ($table==='tvs_private_contacts') $where.=' AND sealed IS NOT NULL';
            }
            $db->exec("DELETE FROM $table$where");
            if ($db->query("SELECT 1 FROM $table$where LIMIT 1")->fetchColumn()) throw new RuntimeException();
        }
        $db->exec('CREATE TABLE IF NOT EXISTS tvs_contact_cleanup (id INTEGER PRIMARY KEY, checked INTEGER NOT NULL)');
        $db->exec('DELETE FROM tvs_contact_cleanup');
        if (!$archive) $db->exec("INSERT INTO tvs_contact_cleanup VALUES(1,$now)");
    }

    public static function mediaReady(PDO $db,int $now):bool {
        if (!$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_media_cleanup'")->fetchColumn()) return false;
        $when=(int)$db->query('SELECT checked FROM tvs_media_cleanup WHERE id=1')->fetchColumn();
        return $when>0&&$when<=$now&&$now-$when<900;
    }

    public static function ready(PDO $db,int $now):bool {
        $last=self::last($db);
        return $last>0 && $last<=$now && $now-$last<900;
    }

    // Архив обрабатываем отдельно, без отметки об успешном запуске на рабочей базе.
    public static function run(PDO $db,Accounts $accounts,int $now,bool $archive=false):void {
        if (PHP_SAPI!=='cli'||(int)$db->query('PRAGMA foreign_keys')->fetchColumn()!==1||
            (int)$db->query('PRAGMA secure_delete')->fetchColumn()!==1) throw new RuntimeException();
        $accounts->atomic(static function() use ($db,$accounts,$now,$archive) {
            $last=self::last($db);
            if ($last>$now) throw new RuntimeException();
            if (!$archive&&$now-$last<45) return;
            $tables=array_flip($db->query("SELECT name FROM sqlite_master WHERE type='table'")->fetchAll(PDO::FETCH_COLUMN));
            $today=intdiv($now+32400,self::DAY)*self::DAY-32400;
            $accounts->cleanup($now);
            self::retireContacts($db,$tables,$now,$archive);
            if (isset($tables['tvs_safety_signals']))
                $db->exec('DELETE FROM tvs_safety_signals WHERE slot+300<='.($now-30*self::DAY));
            if (isset($tables['tvs_incidents'])&&!$archive)
                $db->exec('DELETE FROM tvs_incidents WHERE frozen=0 AND closed<='.($now-30*self::DAY));
            if (isset($tables['tvs_request_limits'])) $db->exec("DELETE FROM tvs_request_limits WHERE expires<=$now");
            if (isset($tables['tvs_board_join_days'])) $db->exec("DELETE FROM tvs_board_join_days WHERE day<$today");
            if (isset($tables['tvs_board_daily_entries'])) $db->exec("DELETE FROM tvs_board_daily_entries WHERE day<$today");
            $closed=$now-1800;
            if (isset($tables['tvs_board_avatars'])) $db->exec("DELETE FROM tvs_board_avatars WHERE meeting_id IN
                (SELECT id FROM tvs_board_meetings WHERE starts<=$closed)");
            if (isset($tables['tvs_board_arrivals'])) $db->exec("DELETE FROM tvs_board_arrivals WHERE meeting_id IN
                (SELECT id FROM tvs_board_meetings WHERE starts<=$closed)");

            // Для остановленной встречи считаем от фактического снятия. Не угадываем его по дате создания.
            $after=$now-self::DAY;
            $start=$after-1800;
            $due="(m.starts>0 AND m.starts<=$start)";
            if (isset($tables['tvs_board_stops'])) $due.=" OR (m.starts=0 AND EXISTS (
                SELECT 1 FROM tvs_board_stops s WHERE s.meeting_id=m.id AND s.stopped>0 AND s.stopped<=$after))";
            // Для старой строки без времени снятия даём полные сутки с первого обнаружения.
            $missing=isset($tables['tvs_board_stops'])?' AND NOT EXISTS (
                SELECT 1 FROM tvs_board_stops s WHERE s.meeting_id=m.id AND s.stopped>0)':'';
            $db->exec('CREATE TABLE IF NOT EXISTS tvs_cleanup_stopped (
                meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE, observed INTEGER NOT NULL)');
            $eligible="NOT EXISTS (SELECT 1 FROM tvs_board_reports r WHERE r.meeting_id=m.id)";
            // Только явно разрешённые дела. Просрочка, старое решение или незакрытая
            // жалоба сами по себе не дают разрешения на удаление. Снимки не меняют
            // статус дел: после снимка модератор мог отменить разрешение.
            $cases=!$archive&&isset($tables['tvs_case_events'],$tables['tvs_board_decisions'],$tables['tvs_rights_requests']);
            if ($cases) {
                $eligible="NOT EXISTS (SELECT 1 FROM tvs_board_reports r
                    LEFT JOIN tvs_board_decisions d ON d.report_id=r.id
                    LEFT JOIN tvs_case_events e ON e.seq=(SELECT max(seq) FROM tvs_case_events WHERE report_id=r.id)
                    WHERE r.meeting_id=m.id AND (d.report_id IS NULL OR e.seq IS NULL OR e.action<>'release' OR e.due>$now))";
                $db->exec("DELETE FROM tvs_rights_requests WHERE id IN (
                    SELECT q.id FROM tvs_rights_requests q JOIN tvs_case_events e
                    ON e.seq=(SELECT max(seq) FROM tvs_case_events WHERE request_id=q.id)
                    WHERE e.action='release' AND e.due<=$now AND EXISTS (
                        SELECT 1 FROM tvs_case_events WHERE request_id=q.id AND action='complete') LIMIT ".self::BATCH.")");
            }
            $db->exec("INSERT OR IGNORE INTO tvs_cleanup_stopped SELECT m.id,$now FROM tvs_board_meetings m
                WHERE m.starts=0 $missing AND $eligible");
            $due.=" OR (m.starts=0 $missing AND EXISTS (SELECT 1 FROM tvs_cleanup_stopped x
                WHERE x.meeting_id=m.id AND x.observed<=$after))";
            $db->exec('CREATE TEMP TABLE cleanup_batch (id TEXT PRIMARY KEY)');
            $count=0;
            do {
                // При наличии жалоб проверяем все решения в той же транзакции.
                $size=$db->exec("INSERT INTO cleanup_batch SELECT m.id FROM tvs_board_meetings m
                    WHERE ($due) AND $eligible
                    ORDER BY m.starts,m.id LIMIT ".self::BATCH);
                if (!$size) break;
                $condition=' IN (SELECT id FROM cleanup_batch)';
                if ($cases) $db->exec('DELETE FROM tvs_board_reports WHERE meeting_id'.$condition);
                // Дополнительные таблицы есть не во всех старых базах. У реакции нет каскада от встречи.
                foreach (['tvs_board_feedback','tvs_board_districts','tvs_board_contacts','tvs_board_reactions'] as $table)
                    if (isset($tables[$table])) $db->exec("DELETE FROM $table WHERE meeting_id".$condition);
                if ($db->exec('DELETE FROM tvs_board_meetings WHERE id'.$condition)!==$size) throw new RuntimeException();
                $count+=$size;
                $db->exec('DELETE FROM cleanup_batch');
            } while ($archive&&$size===self::BATCH);
            $db->exec('DROP TABLE temp.cleanup_batch');
            // Не трогаем существующие архивы. После восстановления действует та же очистка.
            $free='NOT EXISTS (SELECT 1 FROM tvs_board_reports r WHERE r.meeting_id=tvs_board_meetings.id)';
            $pictures="(cover IS NOT NULL OR avatar IS NOT NULL) AND $free";
            $db->exec("UPDATE tvs_board_meetings SET cover=NULL,avatar=NULL WHERE $pictures");
            if ($db->query("SELECT 1 FROM tvs_board_meetings WHERE $pictures LIMIT 1")->fetchColumn()) throw new RuntimeException();
            if (isset($tables['tvs_profile_photos'])) {
                // До снятия удержания сохраняем и снимки связанных с жалобой профилей.
                $participants=isset($tables['tvs_board_participants'])?
                    ' UNION SELECT p.member_id FROM tvs_board_participants p JOIN tvs_board_reports r ON r.meeting_id=p.meeting_id':'';
                $photos="jpeg IS NOT NULL AND user_id NOT IN
                    (SELECT m.owner_id FROM tvs_board_meetings m JOIN tvs_board_reports r ON r.meeting_id=m.id
                    UNION SELECT b.member_id FROM tvs_board_reactions b JOIN tvs_board_reports r ON r.meeting_id=b.meeting_id
                    $participants)";
                $db->exec("UPDATE tvs_profile_photos SET jpeg=NULL WHERE $photos");
                if ($db->query("SELECT 1 FROM tvs_profile_photos WHERE $photos LIMIT 1")->fetchColumn()) throw new RuntimeException();
            }
            $db->exec('CREATE TABLE IF NOT EXISTS tvs_media_cleanup (id INTEGER PRIMARY KEY, checked INTEGER NOT NULL)');
            $db->exec('DELETE FROM tvs_media_cleanup');
            if (!$archive) $db->exec("INSERT INTO tvs_media_cleanup VALUES(1,$now)");
            if ($archive) {
                if (isset($tables['tvs_deletion_exports'])) $db->exec('DELETE FROM tvs_deletion_exports WHERE day=0');
                if (isset($tables['tvs_cleanup'])) $db->exec('DELETE FROM tvs_cleanup');
                return;
            }
            // Только дневной итог и время проверки. При откате ни отметки, ни частичного удаления.
            $db->exec('CREATE TABLE IF NOT EXISTS tvs_cleanup (day INTEGER PRIMARY KEY, checked INTEGER NOT NULL, meetings INTEGER NOT NULL)');
            $db->exec("INSERT INTO tvs_cleanup VALUES ($today,$now,$count)
                ON CONFLICT(day) DO UPDATE SET checked=excluded.checked, meetings=meetings+excluded.meetings");
            $db->exec('DELETE FROM tvs_cleanup WHERE day<'.($today-29*self::DAY));
        },operation:'retention',clock:$now,archive:$archive);
    }
}
