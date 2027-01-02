<?php
declare(strict_types=1);

// Учитываем фактическое удаление из основной SQLite, включая каскады.
// Временные триггеры живут только в соединении приложения и не попадают в архив.
final class DeletionLog {
    private const SYSTEM='ИСПДн «Тусовка» / рабочая база SQLite';
    private const SUBJECTS=[
        'rights_requests'=>['id','Карточка обращения и история действий'],
        'email_users'=>['id','Профиль и связь с почтой'],
        'email_sessions'=>['email_hash','Сеанс'],
        'email_challenges'=>['email_hash','Проверка почты'],
        'email_sends'=>['email_hash','Отправка кода'],
        'request_limits'=>['bucket','Ограничение запросов'],
        'profile_appearance'=>['user_id','Цвет аватара и эмодзи статуса'],
        'profile_schools'=>['user_id','Учебное заведение'],
        'age_access'=>['user_id','Возрастная отметка и ограничения'],
        'registration_consents'=>['user_id','Принятие документов'],
        'portraits'=>['user_id','Фото участника'],
        'profile_photos'=>['user_id','Фото профиля с метаданными',null,'OLD.jpeg IS NOT NULL'],
        'avatar_consents'=>['user_id','Разрешение на показ фото'],
        'avatar_revocations'=>['user_id','История отзывов фото'],
        'cover_confirmations'=>['user_id','Подтверждение прав на обложку','meeting_id'],
        'board_reactions'=>['member_id','Отклик','meeting_id'],
        'board_participants'=>['member_id','Запись об участии','meeting_id'],
        'board_daily_entries'=>['member_id','Суточный лимит разных встреч','meeting_id'],
        'board_join_days'=>['member_id','Дневной учёт участия','meeting_id'],
        'board_arrivals'=>['member_id','Отметка прибытия','meeting_id'],
        'board_hidden'=>['member_id','Скрытие встречи','meeting_id'],
        'board_feedback'=>['member_id','Ответ после встречи','meeting_id'],
        'board_reports'=>['member_id','Жалоба заявителя','meeting_id'],
        'notice_views'=>['member_id','Просмотр уведомлений'],
        'push_subscriptions'=>['member_id','Подписка на уведомления'],
        'profile_phones'=>['user_id','Прежний телефон'],
        'phone_challenges'=>['owner_id','Проверка телефона'],
        'telegram_links'=>['user_id','Привязка Telegram'],
        'telegram_challenges'=>['owner_id','Проверка Telegram'],
        'private_contacts'=>['user_id','Настройки контактов'],
        'meeting_contacts'=>['owner_id','Контакт встречи','meeting_id'],
        'contact_blocks'=>['member_id','Ограничение контактов'],
        'contact_access'=>['viewer_id','Запись о выдаче контакта'],
    ];

    public static function begin(PDO $db):void {
        $db->exec("CREATE TABLE IF NOT EXISTS tvs_deletions (
            seq INTEGER PRIMARY KEY AUTOINCREMENT, removed INTEGER NOT NULL, subject TEXT NOT NULL,
            category TEXT NOT NULL, item TEXT NOT NULL, reason TEXT NOT NULL, method TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS deletions_time ON tvs_deletions(removed,seq);
            CREATE TEMP TABLE IF NOT EXISTS deletion_queue (kind TEXT, subject TEXT, category TEXT, item TEXT, method TEXT);
            DELETE FROM temp.deletion_queue");
        $columns=[];
        foreach ($db->query("SELECT m.name AS t,p.name AS col FROM sqlite_master m,pragma_table_info(m.name) p
            WHERE m.type='table' AND m.name LIKE 'tvs_%'") as $row) $columns[$row['t']][$row['col']]=true;
        $sql='';
        foreach (self::SUBJECTS as $table=>$spec) {
            [$field,$category]=$spec;
            $cols=$columns['tvs_'.$table]??[];
            if (!isset($cols[$field])) continue; // В старой схеме может не быть субъекта.
            $kind=$table==='rights_requests'?'case':match($field) {'email_hash'=>'mail','bucket'=>'limit',default=>'profile'};
            $item=isset($spec[2],$cols[$spec[2]])?'OLD.'.$spec[2]:"''";
            $when=$spec[3]??'1';
            $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_del_$table AFTER DELETE ON main.tvs_$table
                WHEN $when BEGIN INSERT INTO deletion_queue VALUES('$kind',OLD.$field,'$category',$item,'delete'); END;";
        }
        if (isset($columns['tvs_board_meetings'])) {
            foreach (['delete'=>'DELETE','clear'=>'UPDATE OF owner_id'] as $method=>$event) {
                $when=$method==='clear'?"AND NEW.owner_id=''":'';
                $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_meeting_$method AFTER $event ON main.tvs_board_meetings
                    WHEN OLD.owner_id<>'' $when BEGIN
                    INSERT INTO deletion_queue VALUES('profile',OLD.owner_id,'Встреча, место и связь с автором',OLD.id,'$method');
                    INSERT INTO deletion_queue SELECT 'profile',OLD.owner_id,'Обложка',OLD.id,'$method' WHERE OLD.cover IS NOT NULL;
                    INSERT INTO deletion_queue SELECT 'profile',OLD.owner_id,'Копия аватара',OLD.id,'$method' WHERE OLD.avatar IS NOT NULL;
                    END;";
            }
        }
        if (isset($columns['tvs_board_meetings']['cover'],$columns['tvs_board_meetings']['avatar'])) {
            $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_picture_cleanup AFTER UPDATE OF cover,avatar ON main.tvs_board_meetings
                WHEN OLD.owner_id<>'' AND NEW.owner_id=OLD.owner_id BEGIN
                INSERT INTO deletion_queue SELECT 'profile',OLD.owner_id,'Обложка',OLD.id,'clear' WHERE OLD.cover IS NOT NULL AND NEW.cover IS NULL;
                INSERT INTO deletion_queue SELECT 'profile',OLD.owner_id,'Копия аватара',OLD.id,'clear' WHERE OLD.avatar IS NOT NULL AND NEW.avatar IS NULL;
                END;";
        }
        if (isset($columns['tvs_profile_appearance']['status'])) $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_appearance_change
            AFTER UPDATE ON main.tvs_profile_appearance WHEN OLD.color<>NEW.color OR OLD.status<>NEW.status
            BEGIN INSERT INTO deletion_queue VALUES('profile',OLD.user_id,'Цвет аватара и эмодзи статуса','','replace'); END;";
        // Связанные записи могут удаляться явно либо каскадно. При каскаде родитель
        // уже недоступен, поэтому отмечаем их до удаления встречи.
        foreach (['board_contacts'=>'Прежний контакт встречи','board_points'=>'Координаты встречи','board_directions'=>'Уточнения адреса',
            'board_avatars'=>'Разрешение на показ аватарки встречи',
            'board_signatures'=>'Разрешение на показ подписи встречи'] as $table=>$category) {
            if (!isset($columns['tvs_'.$table]['meeting_id'])) continue;
            $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_parent_$table BEFORE DELETE ON main.tvs_board_meetings
                WHEN OLD.owner_id<>'' AND EXISTS(SELECT 1 FROM tvs_$table WHERE meeting_id=OLD.id)
                BEGIN INSERT INTO deletion_queue VALUES('profile',OLD.owner_id,'$category',OLD.id,'delete'); END;
                CREATE TEMP TRIGGER IF NOT EXISTS log_explicit_$table AFTER DELETE ON main.tvs_$table
                BEGIN INSERT INTO deletion_queue SELECT 'profile',owner_id,'$category',OLD.meeting_id,'delete'
                    FROM tvs_board_meetings WHERE id=OLD.meeting_id AND owner_id<>''; END;";
        }
        if (isset($columns['tvs_email_users']['name'],$columns['tvs_email_users']['emoji'])) $sql.="
            CREATE TEMP TRIGGER IF NOT EXISTS log_identity_change AFTER UPDATE OF name,emoji ON main.tvs_email_users
            BEGIN
                INSERT INTO deletion_queue SELECT 'profile',OLD.id,'Имя профиля','','replace' WHERE OLD.name IS NOT NEW.name;
                INSERT INTO deletion_queue SELECT 'profile',OLD.id,'Эмодзи профиля','','replace' WHERE OLD.emoji IS NOT NEW.emoji;
            END;";
        if (isset($columns['tvs_profile_schools']['school'])) $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_school_change
            AFTER UPDATE OF school ON main.tvs_profile_schools WHEN OLD.school IS NOT NEW.school
            BEGIN INSERT INTO deletion_queue VALUES('profile',OLD.user_id,'Учебное заведение','','replace'); END;";
        if (isset($columns['tvs_profile_photos']['jpeg'])) $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_photo_change
            AFTER UPDATE OF jpeg ON main.tvs_profile_photos WHEN OLD.jpeg IS NOT NULL AND NEW.jpeg IS NOT OLD.jpeg
            BEGIN INSERT INTO deletion_queue VALUES('profile',OLD.user_id,'Фото профиля','',
                CASE WHEN NEW.jpeg IS NULL THEN 'clear' ELSE 'replace' END); END;";
        if (isset($columns['tvs_telegram_links']['handle'])) $sql.="CREATE TEMP TRIGGER IF NOT EXISTS log_telegram_change
            AFTER UPDATE OF identity,handle ON main.tvs_telegram_links WHEN OLD.identity<>NEW.identity OR OLD.handle<>NEW.handle
            BEGIN INSERT INTO deletion_queue VALUES('profile',OLD.user_id,'Прежний контакт Telegram','','replace'); END;";
        if ($sql!=='') $db->exec($sql);
    }

    public static function finish(PDO $db,string $secret,int $now,string $operation):void {
        $stmt=$db->prepare('INSERT INTO tvs_deletions(removed,subject,category,item,reason,method) VALUES(?,?,?,?,?,?)');
        $tag=static fn($kind,$value)=>hash_hmac('sha256',"deletion-v1\0".$kind."\0".$value,$secret);
        foreach ($db->query('SELECT * FROM temp.deletion_queue') as $row) {
            $category=$row['category'];
            $reason=match($operation) {
                'retention'=>'Окончание срока хранения или действия права',
                'removeProfile'=>'Подтверждённое удаление профиля',
                'interest'=>'Отказ от участия или замена встречи',
                'revokeContacts'=>'Скрытие контакта организатором',
                'unblockContacts'=>'Снятие ограничения',
                'arrival'=>'Изменение отметки прибытия',
                'stop','stopAll'=>'Прекращение показа встречи',
                'hideSignature'=>'Скрытие подписи организатором',
                'decide','removePortrait'=>'Решение модератора',
                'logout'=>'Завершение сеанса',
                'delivery'=>'Сбой доставки кода',
                default=>match($category) {
                    'Сеанс','Проверка почты','Проверка Telegram'=>'Завершение, замена или истечение срока проверки или сеанса',
                    'Привязка Telegram','Контакт встречи'=>'Отзыв, смена контакта или окончание права показа',
                    default=>'Изменение или прекращение действия записи пользователем'
                }
            };
            // Очистка просроченных записей может сработать и внутри другого действия.
            if ($operation!=='removeProfile') $reason=match($category) {
                'Ограничение запросов','Дневной учёт участия','Запись о выдаче контакта','Отправка кода'=>'Прекращение учёта или окончание срока действия',
                'Проверка Telegram'=>'Завершение или прекращение проверки Telegram',
                'Фото профиля'=>$row['method']==='replace'?'Замена фотографии':'Удаление фотографии',
                'Прежний контакт Telegram'=>'Замена привязки Telegram',
                default=>$reason,
            };
            if ($operation==='retention'&&in_array($category,['Карточка обращения и история действий','Жалоба заявителя'],true))
                $reason='Окончание хранения по решению оператора';
            $stmt->execute([$now,$row['kind'].'-'.$tag($row['kind'],$row['subject']),$category,
                $row['item']===''?'':$tag('meeting',$row['item']),$reason,$row['method']]);
        }
        $db->exec('DELETE FROM temp.deletion_queue');
    }


    private static function check(bool $ok):void {
        if (!$ok) throw new RuntimeException('deletion journal');
    }

    public static function ready(PDO $db,int $now):bool {
        if (!$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_deletion_exports'")->fetchColumn()) return false;
        $checked=(int)$db->query('SELECT checked FROM tvs_deletion_exports WHERE day=0')->fetchColumn();
        return $checked>0 && $now>=$checked && $now-$checked<900;
    }

    // Дата закрывается в полночь Якутска. Повтор после сбоя между rename и COMMIT
    // принимает только идентичный файл. Не перезаписываем доказательства после восстановления.
    private static function writeDay(PDO $db,string $dir,int $day,string $secret):string {
        $path=$dir.'/'.gmdate('Y-m-d',$day+32400).'.jsonl';
        $tmp=$dir.'/.pending';
        self::check(!is_link($tmp)&&!is_link($path));
        if (file_exists($tmp)) self::check(is_file($tmp)&&stat($tmp)['nlink']===1&&unlink($tmp));
        $out=fopen($tmp,'xb');
        self::check($out!==false);
        try {
            self::check(chmod($tmp,0600));
            $rows=$db->prepare('SELECT * FROM tvs_deletions WHERE removed>=? AND removed<? ORDER BY seq');
            $rows->execute([$day,$day+86400]);
            foreach ($rows as $r) {
                $event=['version'=>1,'event'=>(int)$r['seq'],'system'=>self::SYSTEM,
                    'scope'=>'Только рабочая база. Остальные копии требуют проверки.',
                    'removedAt'=>gmdate('Y-m-d\TH:i:s',$r['removed']+32400).'+09:00','subject'=>$r['subject'],
                    'category'=>$r['category'],'meeting'=>$r['item'],'reason'=>$r['reason'],'method'=>$r['method']];
                $event['mac']=hash_hmac('sha256',"export-v1\0".json_encode($event,JSON_THROW_ON_ERROR),$secret);
                $line=json_encode($event,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)."\n";
                self::check(fwrite($out,$line)===strlen($line));
            }
            self::check(fflush($out)&&fsync($out));
            fclose($out);
            $hash=hash_file('sha256',$tmp);
            self::check(is_string($hash));
            if (!file_exists($path)) self::check(rename($tmp,$path));
            self::check(self::matches($path,$hash));
            return $hash;
        } finally {
            if (is_resource($out)) fclose($out);
            if (is_file($tmp)) unlink($tmp);
        }
    }
    private static function matches(string $file,string $hash):bool {
        clearstatcache(true,$file);
        return !is_link($file)&&is_file($file)&&(fileperms($file)&0777)===0600&&stat($file)['nlink']===1
            &&hash_file('sha256',$file)===$hash;
    }
    public static function export(PDO $db,string $base,string $secret,int $now):void {
        self::check(PHP_SAPI==='cli'&&strlen($secret)>=32&&realpath($base)===$base&&(fileperms($base)&0077)===0);
        $dir=$base.'/deletions-v1';
        if (!is_dir($dir)&&!is_link($dir)) self::check(mkdir($dir,0700)||is_dir($dir));
        self::check(realpath($dir)===$dir&&!is_link($dir)&&(fileperms($dir)&0077)===0&&is_writable($dir));
        $today=intdiv($now+32400,86400)*86400-32400;
        $db->exec('BEGIN IMMEDIATE');
        try {
            $db->exec("CREATE TABLE IF NOT EXISTS tvs_deletion_exports(day INTEGER PRIMARY KEY, checked INTEGER NOT NULL, digest TEXT NOT NULL)");
            $last=(int)$db->query('SELECT checked FROM tvs_deletion_exports WHERE day=0')->fetchColumn();
            self::check($last<=$now);
            if ($now-$last>=45) {
                // Проверяем запись на хостинге и до первой фактической выгрузки.
                if (!$last) {
                    $probe=$dir.'/.check-'.bin2hex(random_bytes(8));
                    $fd=fopen($probe,'xb');
                    self::check($fd!==false);
                    try {
                        self::check(fwrite($fd,'v1')===2&&fflush($fd)&&fsync($fd));
                    } finally {
                        fclose($fd);
                        self::check(unlink($probe));
                    }
                }
                // Закрываем пропущенные дни в хронологическом порядке. Дни без событий не создают файлов.
                $from=(int)$db->query('SELECT max(day) FROM tvs_deletion_exports')->fetchColumn();
                $min=$from>0?$from+86400:1;
                $first=$db->query("SELECT min(removed) FROM tvs_deletions WHERE removed>=$min AND removed<$today")->fetchColumn();
                while ($first!==null) {
                    $day=intdiv((int)$first+32400,86400)*86400-32400;
                    $digest=self::writeDay($db,$dir,$day,$secret);
                    $db->prepare('INSERT INTO tvs_deletion_exports VALUES(?,?,?)')->execute([$day,$now,$digest]);
                    $min=$day+86400;
                    $first=$db->query("SELECT min(removed) FROM tvs_deletions WHERE removed>=$min AND removed<$today")->fetchColumn();
                }
                // Полные три календарных года для последнего события суток, включая 29 февраля.
                $days=$db->query('SELECT day,digest FROM tvs_deletion_exports WHERE day>0 ORDER BY day')->fetchAll(PDO::FETCH_ASSOC);
                $latest=end($days);
                foreach ($days as $row) {
                    $day=(int)$row['day'];
                    $date=gmdate('Y-m-d',$day+32400);
                    $path=$dir.'/'.$date.'.jsonl';
                    if ($date>=gmdate('Y-m-d',$today+32400-3*365*86400)) break;
                    if ((new DateTimeImmutable($date.'T00:00:00+09:00'))->modify('+3 years +1 day')->getTimestamp()>$today) break;
                    self::check(!is_link($path)&&(!file_exists($path)||(self::matches($path,$row['digest'])&&unlink($path))));
                    $db->prepare('DELETE FROM tvs_deletions WHERE removed>=? AND removed<?')->execute([$day,$day+86400]);
                    $db->prepare('DELETE FROM tvs_deletion_exports WHERE day=?')->execute([$day]);
                    $dayExpired=$day;
                }
                if ($latest&&$latest['day']>($dayExpired??0)) {
                    self::check(self::matches($dir.'/'.gmdate('Y-m-d',$latest['day']+32400).'.jsonl',$latest['digest']));
                }
                $db->exec("INSERT OR REPLACE INTO tvs_deletion_exports VALUES(0,$now,'')");
            }
            $db->exec('COMMIT');
        } catch(Throwable $e) {
            $db->exec('ROLLBACK');
            throw $e;
        }
    }
}
