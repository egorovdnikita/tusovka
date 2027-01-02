<?php
declare(strict_types=1);

// Имя и эмодзи берутся из профиля.
final class Board {
    use Incidents, Casework, Moderation, Participation, MeetingContacts, Rendezvous, Notices;
    private const AVATAR_CONSENT='avatar-v1';
    private const DISTRICTS=['auto','gagarin','gubin','october','industry','saysar','stroitel','center'];
    public function __construct(private PDO $db, private Accounts $accounts,private ?WebPush $push=null,
        private bool $meetingNotifications=false) {}
    private function query(string $sql, ...$args): PDOStatement {
        $q=$this->db->prepare($sql);
        $q->execute($args);
        return $q;
    }
    private function fields(array $input, array $allowed):void {
        if (array_diff(array_keys($input),$allowed)) throw new ApiError(400,'fields');
    }
    private function text(mixed $s, int $max):string {
        if (!is_string($s) || !preg_match('/[^\s\p{Cf}]/u',$s) || mb_strlen($s,'UTF-8')>$max ||
            preg_match('/[\p{Cc}\x{202a}-\x{202e}\x{2066}-\x{2069}]/u',$s)) throw new ApiError(400,'fields');
        return trim($s);
    }
    // Контактные данные и закрытые детали не должны попадать в открытую карточку.
    private const PUBLIC_PATTERNS=[__PUBLIC_PATTERNS__];
    private static function publicIssue(string $value,bool $alias=false):?string {
        $clean=preg_replace('/[\p{Cf}\x{FE00}-\x{FE0F}]/u','',$value);
        if ($clean===null) return 'fields';
        $clean=strtr($clean,['０'=>'0','１'=>'1','２'=>'2','３'=>'3','４'=>'4',
            '５'=>'5','６'=>'6','７'=>'7','８'=>'8','９'=>'9']);
        foreach (self::PUBLIC_PATTERNS as $issue=>$pattern) {
            if (!$alias&&$issue==='alias') continue;
            if (preg_match($pattern,$clean)!==0) return $issue;
        }
        return null;
    }
    // Подпись действует для конкретного снимка оформления в конкретной публикации.
    // Не храним вторую копию псевдонима и не раскрываем последующие правки профиля.
    private function signature(string $id,array $person):string {
        // У старых публикаций не было отдельного выбора. Редакция документов сама по себе его не даёт.
        return 'explicit-v1:'.$this->accounts->publicId('publication-opt-in-v1:'.$id.':'.json_encode([
            $person['name'],$person['emoji'],$person['avatarColor']??'',$person['statusEmoji']??''
        ],JSON_THROW_ON_ERROR));
    }
    // Районы остаются только у ранее опубликованных встреч.
    private function districtColumn():string {
        return $this->hasTable('tvs_board_districts')?
            '(SELECT district FROM tvs_board_districts d WHERE d.meeting_id=m.id) AS district':'NULL AS district';
    }
    // Дробная часть не зависит от локали и не меняется при повторной публикации.
    private static function pointMicros(mixed $point):?array {
        validateMeetingPoint($point);
        if ($point===null) return null;
        return ['lat_e6'=>(int)round($point['lat']*1_000_000),'lng_e6'=>(int)round($point['lng']*1_000_000)];
    }
    private static function pointDegrees(?array $row):?array {
        if (!isset($row['lat_e6'],$row['lng_e6'])) return null;
        return ['lat'=>$row['lat_e6']/1_000_000,'lng'=>$row['lng_e6']/1_000_000];
    }
    private function pointColumns():array {
        if (!$this->hasTable('tvs_board_points')) return ['NULL AS lat_e6,NULL AS lng_e6',''];
        return ['p.lat_e6,p.lng_e6','LEFT JOIN tvs_board_points p ON p.meeting_id=m.id'];
    }
    private const EMPTY_DIRECTIONS=['entrance'=>'','floor'=>'','room'=>''];
    private function directionsInput(array $a):array {
        $result=self::EMPTY_DIRECTIONS;
        foreach (['entrance'=>12,'floor'=>12,'room'=>40,'landmark'=>100] as $key=>$max) {
            if (!array_key_exists($key,$a)) continue;
            if (!is_string($a[$key])) throw new ApiError(400,'fields');
            $value=preg_replace('/^[\s\x{feff}]+|[\s\x{feff}]+$/u','',$a[$key]);
            if ($value==='') continue;
            $result[$key]=$this->text($value,$max);
            $issue=self::publicIssue($value);
            if ($issue==='contact'||($key==='landmark'&&$issue)) throw new ApiError(422,'landmark');
        }
        return $result;
    }
    // Читаем только после проверки прав, отдельно от любых общедоступных карточек.
    private function landmarkColumn():bool {
        return (bool)$this->db->query("SELECT 1 FROM pragma_table_info('tvs_board_directions') WHERE name='landmark'")->fetchColumn();
    }
    private function storedDirections(string $id):array {
        if (!$this->hasTable('tvs_board_directions')) return self::EMPTY_DIRECTIONS;
        $extra=$this->landmarkColumn()?',landmark':'';
        $row=$this->query("SELECT entrance,floor,room$extra FROM tvs_board_directions WHERE meeting_id=?",$id)
            ->fetch(PDO::FETCH_ASSOC)?:self::EMPTY_DIRECTIONS;
        if (($row['landmark']??'')==='') unset($row['landmark']);
        return $row;
    }
    private function directions(array $a,string $viewer,string $id):array {
        $this->fields($a,['op','id','profileId']);
        if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $owner=$this->query('SELECT owner_id FROM tvs_board_meetings WHERE id=? AND starts>?',$id,time()-1800)->fetchColumn();
        if (!$owner) throw new ApiError(404,'missing');
        if (!$this->meetingMember($id,$viewer,$owner)) throw new ApiError(403,'forbidden');
        return $this->storedDirections($id);
    }
    // После обновления открытый черновик может повторить тот же район уже в новом формате.
    private static function audience(string $community,?string $district):array {
        return in_array($community,self::DISTRICTS,true)?['all',$community]:[$community,$district];
    }
    private function get(string $viewer,?string $id=null):array {
        [$coordinates,$pointJoin]=$this->pointColumns();
        $hasDirections=$this->hasTable('tvs_board_directions')?
            'EXISTS(SELECT 1 FROM tvs_board_directions d WHERE d.meeting_id=m.id)':'0';
        $theme=$this->hasTable('tvs_board_themes')?
            '(SELECT theme FROM tvs_board_themes t WHERE t.meeting_id=m.id)':'NULL';
        $args=[];
        $hidden='0';
        if ($viewer!==''&&$this->hasTable('tvs_board_hidden')) {
            $hidden='EXISTS(SELECT 1 FROM tvs_board_hidden h WHERE h.meeting_id=m.id AND h.member_id=?)';
            $args[]=$viewer;
        }
        $paused=$this->safetyPause();
        $canContact=$paused?'0':$this->contactAccess($viewer,$args);
        // Старый анонимный отклик учитывается в общем счётчике, но не подтверждает участие.
        $participating='0';
        if ($viewer!==''&&$this->hasTable('tvs_board_participants')) {
            $participating='EXISTS(SELECT 1 FROM tvs_board_participants p WHERE p.meeting_id=m.id AND p.member_id=?)';
            $args[]=$viewer;
        }
        $args[]=$viewer;
        $args[]=$viewer;
        $args[]=time()-1800;
        if ($id!==null) $args[]=$id;
        $signature=$this->hasTable('tvs_board_signatures')?
            '(SELECT stamp FROM tvs_board_signatures WHERE meeting_id=m.id)':'NULL';
        // Привязки старых клиентов не подтверждают разрешение именно для этой аватарки.
        $avatar=$this->accounts->contactsEnabled&&!$paused&&$this->hasTable('tvs_board_avatars')?
            '(SELECT a.consent FROM tvs_board_avatars a JOIN tvs_portraits p ON p.stamp=a.stamp
                WHERE a.meeting_id=m.id AND p.user_id=m.owner_id)':'NULL';
        $rows=$this->query('SELECT '.$signature.' AS stamp,'.$avatar.' AS avatar_consent,m.id,m.title,m.place,m.starts,m.community,m.owner_id,'.$coordinates.','.$hasDirections.' AS has_directions,
            '.$this->districtColumn().','.$theme.' AS theme,'.$hidden.' AS hidden,'.$canContact.' AS can_contact,
            (SELECT COUNT(*) FROM tvs_board_reactions r WHERE r.meeting_id=m.id) AS interest,
            '.$participating.' AS participating,
            EXISTS(SELECT 1 FROM tvs_board_reports q WHERE q.meeting_id=m.id AND q.member_id=?) AS reported,
            EXISTS(SELECT 1 FROM tvs_board_reactions r WHERE r.meeting_id=m.id AND r.member_id=?) AS liked
            FROM tvs_board_meetings m '.$pointJoin.'
            WHERE m.starts>? '.($id===null?'':'AND m.id=? ').'ORDER BY m.starts,m.id',...$args);
        $all=$rows->fetchAll(PDO::FETCH_ASSOC);
        $authors=[];
        foreach (array_chunk(array_unique(array_column($all,'owner_id')),200) as $ids) {
            $fields=implode(',',array_fill(0,count($ids),'?'));
            $q=$this->db->prepare("SELECT id,name,emoji FROM tvs_email_users WHERE id IN ($fields)");
            $q->execute($ids);
            foreach ($q as $author) $authors[$author['id']]=['name'=>$author['name'],'emoji'=>$author['emoji'],
                'publicId'=>$this->accounts->publicId($author['id'])]+$this->accounts->appearance($author['id']);
        }
        $items=[];
        $adult=$this->viewerAllowed($viewer);
        foreach ($all as $r) {
            if (!isset($authors[$r['owner_id']])) continue;
            $author=$authors[$r['owner_id']];
            $inside=$adult&&($r['owner_id']===$viewer||($r['participating']&&
                $this->meetingMember($r['id'],$viewer,$r['owner_id'])));
            $visible=isset($r['stamp'])&&hash_equals($r['stamp'],$this->signature($r['id'],$author))
                &&!self::publicIssue($author['name'],true);
            $publicAvatar=$visible&&$r['avatar_consent']===self::AVATAR_CONSENT;
            if (($inside||$publicAvatar)&&!$paused&&$r['starts']>time()-1800) $author+=$this->accounts->portrait($r['owner_id']);
            if ($inside&&!$paused&&$this->accounts->telegramVerified($r['owner_id'],$r['id'])) $author['telegramVerified']=true;
            if (!$inside) {
                if ($visible&&!$paused) unset($author['publicId']);
                else $author=['name'=>'Организатор','emoji'=>'👤'];
            }
            // Для прежних карточек исключаем опасный текст из всех представлений.
            // Исходные записи и материалы разбора жалоб остаются в базе.
            if (self::publicIssue($r['title'])) $r['title']='Встреча';
            if (self::publicIssue($r['place'])) {
                $r['place']='Адрес скрыт';
                $r['lat_e6']=$r['lng_e6']=null;
            }
            $local=(int)$r['starts']+32400;
            $showDirections=$inside&&!$paused&&!$r['hidden']&&(bool)$r['has_directions'];
            $items[]=['id'=>$r['id'],'title'=>$r['title'],'place'=>$r['place'],'date'=>gmdate('Y-m-d',$local),
                'time'=>gmdate('H:i',$local),'community'=>$r['community'],'listed'=>true,'version'=>1,
                'district'=>$r['district'],'point'=>self::pointDegrees($r),'theme'=>$r['theme'],'hidden'=>(bool)$r['hidden'],
                ...($viewer!==''&&$r['owner_id']===$viewer&&$this->accounts->contactsEnabled?['visibilityVersion'=>$this->visibilityVersion($r['id'])]:[]),
                ...($r['owner_id']===$viewer&&$this->canRevokeContacts($viewer,$r['id'])?['canRevokeContacts'=>true]:[]),
                ...($this->accounts->telegramAvailable()?['canContact'=>!$r['hidden']&&(bool)$r['can_contact']]:[]),
                'hasDirections'=>$showDirections,'mine'=>$r['owner_id']===$viewer,'photo'=>false,'hasAvatar'=>false,
                'interest'=>(int)$r['interest'],'liked'=>(bool)$r['liked'],'participating'=>(bool)$r['participating'],
                'reported'=>$viewer!==''&&(bool)$r['reported'],
                'description'=>'','group'=>'',
                'author'=>$author]+($r['owner_id']===$viewer?['signatureVisible'=>$visible,
                    ...($publicAvatar&&isset($author['portrait'])?['avatarVisible'=>true]:[])]:[]);
        }
        if ($id===null) return $items;
        return $items[0]??throw new ApiError(404,'missing');
    }
    // Вызывается только после проверки владельца встречи в одной транзакции.
    private function hideSignature(string $id):void {
        if ($this->hasTable('tvs_board_signatures'))
            $this->query('DELETE FROM tvs_board_signatures WHERE meeting_id=?',$id);
    }

    // Вызывается в транзакции после проверки владельца и открытой подписи встречи.
    private function grantAvatar(string $id,string $owner,array $a):void {
        if (($a['publicAvatarConsent']??null)!==self::AVATAR_CONSENT) throw new ApiError(422,'consent');
        if (!$this->accounts->contactsEnabled) throw new ApiError(503,'paused');
        if ($this->safetyPause()) throw new ApiError(503,'safetyPause');
        $stamp=$a['portraitStamp']??null;
        if (!is_string($stamp)||($this->accounts->portrait($owner,true)['portraitStamp']??null)!==$stamp||
            !$this->accounts->portrait($owner)) throw new ApiError(409,'changed');
        // Удаление подписи или замена снимка навсегда отзывают привязку. Копию файла не создаём.
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_avatars (
            meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_signatures(meeting_id) ON DELETE CASCADE,
            stamp TEXT NOT NULL REFERENCES tvs_portraits(stamp) ON DELETE CASCADE,
            consent TEXT NOT NULL, created INTEGER NOT NULL)');
        $this->query('INSERT INTO tvs_board_avatars(meeting_id,stamp,consent,created) VALUES(?,?,?,?)
            ON CONFLICT(meeting_id) DO UPDATE SET stamp=excluded.stamp,consent=excluded.consent,created=excluded.created
            WHERE stamp<>excluded.stamp OR consent<>excluded.consent',$id,$stamp,self::AVATAR_CONSENT,time());
    }

    public const PUBLIC_RULES='__CONTACTS_AGREEMENT__';
    private function publish(string $owner,?string $school,array $a,string $token):array {
        $this->fields($a,['op','profileId','draftId','title','place','point','entrance','floor','room','date','time','community','district','theme','signature','publicSignature','landmark','portraitStamp','publicAvatarConsent','listed','contactConsent','contactRevision','contactTelegram','telegramProof','saveTelegram','telegramSaveApproval']);
        if (($a['profileId']??null)!==$owner) throw new ApiError(409,'account');
        $draft=$this->text($a['draftId']??null,36);
        if (!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$draft)
            || ($a['listed']??null)!==true) throw new ApiError(400,'fields');
        $title=$this->text($a['title']??null,90);
        $place=$this->text($a['place']??null,120);
        $issue=self::publicIssue($title)??self::publicIssue($place);
        if ($issue!==null) throw new ApiError(422,$issue);
        $point=self::pointMicros($a['point']??null);
        $directions=$this->directionsInput($a);
        $theme=$a['theme']??null;
        if ($theme!==null&&!in_array($theme,['coffee','study','music','games','anime','photo','sport','other'],true))
            throw new ApiError(400,'fields');
        $community=$a['community']??null;
        $district=$a['district']??null;
        $currentFeed=$school!==null&&$community===$school&&$district===null;
        $local=$this->text($a['date']??null,10).' '.$this->text($a['time']??null,5);
        $start=DateTimeImmutable::createFromFormat('!Y-m-d H:i',$local,new DateTimeZone('+09:00'));
        if (!$start || $start->format('Y-m-d H:i')!==$local) throw new ApiError(400,'date');
        // Старые клиенты автоматически присылали signature для любой встречи.
        if (array_key_exists('publicSignature',$a)&&!is_bool($a['publicSignature'])) throw new ApiError(400,'fields');
        $publishSignature=$a['publicSignature']??false;
        if ($publishSignature&&!isset($a['signature'])) throw new ApiError(400,'fields');
        $publishAvatar=array_key_exists('publicAvatarConsent',$a);
        if ($publishAvatar&&(!$publishSignature||$a['publicAvatarConsent']!==self::AVATAR_CONSENT))
            throw new ApiError(422,'consent');
        $prior=$this->query('SELECT id,title,place,community,starts FROM tvs_board_meetings
            WHERE owner_id=? AND draft_id=?',$owner,$draft)->fetch(PDO::FETCH_ASSOC);
        if ($prior) {
            // После потери ответа идентичный повтор безопасен. Другую редакцию не выдаём за сохранённую.
            $item=$this->get($owner,$prior['id']);
            // При смене учебного заведения возвращаем прежнюю публикацию даже по новому выбору.
            $sameFeed=$currentFeed||(is_string($community)&&($district===null||is_string($district))
                &&self::audience($prior['community'],$item['district'])===self::audience($community,$district));
            if (!$this->sameContactGrant($owner,$prior['id'],$a)
                || !$sameFeed
                || $item['point']!==self::pointDegrees($point)
                || $this->storedDirections($prior['id'])!==$directions
                || [$prior['title'],$prior['place'],(int)$prior['starts'],$item['theme']]
                !==[$title,$place,$start->getTimestamp(),$theme]) $item['draftConflict']=true;
            // Повтор после потери ответа может сузить доступ, но никогда не открывает его.
            elseif (!$publishSignature) {
                $this->hideSignature($prior['id']);
                $item['signatureVisible']=false;
                unset($item['avatarVisible']);
            } elseif (!$publishAvatar&&$this->hasTable('tvs_board_avatars')) {
                $this->query('DELETE FROM tvs_board_avatars WHERE meeting_id=?',$prior['id']);
                unset($item['avatarVisible']);
            }
            return $item;
        }
        // Клиент подтверждает ожидаемую ленту. Новую публикацию привязывает сервер.
        if (!$currentFeed) throw new ApiError(409,'school');
        $grant=$this->contactGrant($owner,$a);
        $author=null;
        if ($publishSignature) {
            $author=$this->query('SELECT name,emoji FROM tvs_email_users WHERE id=?',$owner)->fetch(PDO::FETCH_ASSOC)
                +$this->accounts->appearance($owner)+['avatarColor'=>'','statusEmoji'=>''];
            $expected=$a['signature']??null;
            if (!is_array($expected)||count($expected)!==4) throw new ApiError(400,'fields');
            foreach ($author as $k=>$value) if (($expected[$k]??null)!==$value) throw new ApiError(409,'changed');
            if ($issue=self::publicIssue($author['name'],true))
                throw new ApiError(422,$issue==='details'?'aliasDetails':($issue==='fields'?'fields':'alias'));
        }
        $now=time();
        if ($start->getTimestamp()<=$now || $start->format('Y-m-d')>gmdate('Y-m-d',$now+32400+90*86400)) throw new ApiError(400,'date');
        if ((int)$this->query('SELECT COUNT(*) FROM tvs_board_meetings WHERE owner_id=? AND created>?',$owner,$now-3600)->fetchColumn()>=20) throw new ApiError(429,'limit');
        $id=bin2hex(random_bytes(16));
        $this->query('INSERT INTO tvs_board_meetings (id,owner_id,draft_id,title,place,starts,created,community)
            VALUES(?,?,?,?,?,?,?,?)',$id,$owner,$draft,$title,$place,$start->getTimestamp(),$now,$school);
        if ($author!==null) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_signatures (
                meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
                stamp TEXT NOT NULL,terms_version TEXT NOT NULL)');
            $this->query('INSERT INTO tvs_board_signatures VALUES(?,?,?)',$id,$this->signature($id,$author),self::PUBLIC_RULES);
            if ($publishAvatar) $this->grantAvatar($id,$owner,$a);
            // Старый клиент мог прислать метку. Публичного доступа она не даёт.
            elseif (isset($a['portraitStamp'])&&(!is_string($a['portraitStamp'])||
                ($this->accounts->portrait($owner,true)['portraitStamp']??null)!==$a['portraitStamp']))
                throw new ApiError(409,'changed');
        }
        $this->storeContactGrant($owner,$id,$grant,$now,$token);
        if ($theme!==null) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_themes (
                meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE, theme TEXT NOT NULL)');
            $this->query('INSERT INTO tvs_board_themes(meeting_id,theme) VALUES(?,?)',$id,$theme);
        }
        if ($point!==null) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_points (
                meeting_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
                lat_e6 INTEGER NOT NULL CHECK(lat_e6 BETWEEN 61770000 AND 62275000),
                lng_e6 INTEGER NOT NULL CHECK(lng_e6 BETWEEN 129380000 AND 129970000))');
            $this->query('INSERT INTO tvs_board_points(meeting_id,lat_e6,lng_e6) VALUES(?,?,?)',
                $id,$point['lat_e6'],$point['lng_e6']);
        }
        if ($directions!==self::EMPTY_DIRECTIONS) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_directions (
                meeting_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
                entrance TEXT NOT NULL, floor TEXT NOT NULL, room TEXT NOT NULL)');
            if (!$this->landmarkColumn()) $this->db->exec("ALTER TABLE tvs_board_directions ADD COLUMN landmark TEXT NOT NULL DEFAULT ''");
            $this->query('INSERT INTO tvs_board_directions(meeting_id,entrance,floor,room,landmark) VALUES(?,?,?,?,?)',
                $id,$directions['entrance'],$directions['floor'],$directions['room'],$directions['landmark']??'');
        }
        return $this->get($owner,$id);
    }
    // При откате старый PHP тоже отфильтрует starts=0. Точное время хранится отдельно.
    private function stops():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_stops (
            meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            original_start INTEGER NOT NULL, stopped INTEGER NOT NULL)');
    }

    private function personal(array $a,string $owner,?string $school):array {
        $op=$a['op'];
        $this->fields($a,in_array($op,['stop','hideSignature'],true)?['op','profileId','id']:['op','profileId']);
        if (($a['profileId']??null)!==$owner) throw new ApiError(409,'account');
        if ($op!=='hideSignature') $this->stops();
        if ($op==='export') {
            $hasConsents=$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_registration_consents'")->fetchColumn();
            [$coordinates,$pointJoin]=$this->pointColumns();
            $withDirections=$this->hasTable('tvs_board_directions');
            $addressFields=$withDirections?'d.entrance,d.floor,d.room,'.($this->landmarkColumn()?'d.landmark,':''):'';
            $addressJoin=$withDirections?'LEFT JOIN tvs_board_directions d ON d.meeting_id=m.id':'';
            $meetings=$this->query('SELECT m.id,title,place,community,'.$this->districtColumn().','.$coordinates.','.$addressFields.'
                created,COALESCE(original_start,starts) AS starts,stopped,avatar IS NOT NULL AS has_avatar,cover IS NOT NULL AS has_photo
                FROM tvs_board_meetings m LEFT JOIN tvs_board_stops s ON s.meeting_id=m.id '.$pointJoin.' '.$addressJoin.'
                WHERE owner_id=? ORDER BY created',$owner)->fetchAll(PDO::FETCH_ASSOC);
            foreach ($meetings as &$meeting) {
                $meeting['point']=self::pointDegrees($meeting);
                unset($meeting['lat_e6'],$meeting['lng_e6']);
            }
            unset($meeting);
            $personal=$this->contactExport($owner);
            if ($this->hasTable('tvs_board_avatars'))
                $personal['publicAvatars']=$this->query('SELECT a.meeting_id,a.consent,a.created FROM tvs_board_avatars a
                    JOIN tvs_board_meetings m ON m.id=a.meeting_id WHERE m.owner_id=? ORDER BY a.created,a.meeting_id',
                    $owner)->fetchAll(PDO::FETCH_ASSOC);
            $age=$this->accounts->ageRecord($owner);
            if ($age) $personal['age']=array_diff_key($age,['report_id'=>true]);
            foreach (['arrivals'=>'meeting_id,arrived','feedback'=>'meeting_id,outcome,again,submitted'] as $kind=>$columns) {
                if ($this->hasTable('tvs_board_'.$kind))
                    $personal[$kind]=$this->query("SELECT $columns FROM tvs_board_$kind WHERE member_id=?",$owner)->fetchAll(PDO::FETCH_ASSOC);
            }
            return [
                'profile'=>['school'=>$school]+$personal+$this->query('SELECT name,emoji FROM tvs_email_users WHERE id=?',$owner)->fetch(PDO::FETCH_ASSOC)+$this->accounts->appearance($owner)+$this->accounts->portrait($owner,true),
                'registration'=>$hasConsents?($this->query('SELECT agreement_version,privacy_version,accepted_at
                    FROM tvs_registration_consents WHERE user_id=?',$owner)->fetch(PDO::FETCH_ASSOC)?:null):null,
                'meetings'=>$meetings,
                'reactions'=>$this->query('SELECT meeting_id FROM tvs_board_reactions WHERE member_id=?',$owner)->fetchAll(PDO::FETCH_COLUMN),
                'reports'=>$this->query('SELECT id,meeting_id,reason,created FROM tvs_board_reports WHERE member_id=?',$owner)->fetchAll(PDO::FETCH_ASSOC)
            ];
        }
        $args=[$owner,time()-1800];
        $where='owner_id=? AND starts>?';
        if ($op==='stop'||$op==='hideSignature') {
            $id=$a['id']??null;
            if (!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)) throw new ApiError(400,'fields');
            if (!$this->query('SELECT 1 FROM tvs_board_meetings WHERE id=? AND owner_id=?',$id,$owner)->fetchColumn())
                throw new ApiError(404,'missing');
            if ($op==='hideSignature') {
                $this->hideSignature($id);
                return ['signatureVisible'=>false];
            }
            $where.=' AND id=?';
            $args[]=$id;
        }
        return $this->stopShowing($where,$args);
    }

    private function stopShowing(string $where,array $args):array {
        $this->query("INSERT INTO tvs_board_stops SELECT id,starts,? FROM tvs_board_meetings WHERE $where",time(),...$args);
        if ($this->hasTable('tvs_board_avatars'))
            $this->query("DELETE FROM tvs_board_avatars WHERE meeting_id IN (SELECT id FROM tvs_board_meetings WHERE $where)",...$args);
        $count=$this->query("UPDATE tvs_board_meetings SET starts=0 WHERE $where",...$args)->rowCount();
        $this->purgeClosedContacts();
        return ['stopped'=>$count];
    }

    // Только из транзакции подтверждённого удаления профиля.
    public function eraseOwner(string $owner):void {
        $mine='SELECT id FROM tvs_board_meetings WHERE owner_id=?';
        $this->query("DELETE FROM tvs_board_reactions WHERE member_id=? OR meeting_id IN ($mine)",$owner,$owner);
        $this->query('DELETE FROM tvs_board_reports WHERE member_id=?',$owner);
        $this->stops();
        $this->query("DELETE FROM tvs_board_stops WHERE meeting_id IN ($mine)",$owner);
        foreach (['tvs_contact_visibility','tvs_board_hidden','tvs_board_themes','tvs_board_districts','tvs_board_points','tvs_board_directions','tvs_board_signatures'] as $table) {
            if ($this->hasTable($table)) $this->query("DELETE FROM $table WHERE meeting_id IN ($mine)",$owner);
        }
        // Чужие жалобы сохраняют номер и причину, но не содержимое публикации и не связь с автором.
        $this->query("DELETE FROM tvs_board_meetings WHERE owner_id=? AND NOT EXISTS
            (SELECT 1 FROM tvs_board_reports WHERE meeting_id=tvs_board_meetings.id)",$owner);
        $this->query("UPDATE tvs_board_meetings SET owner_id='',draft_id=id,title='',place='',community='',
            starts=0,created=0,cover=NULL,avatar=NULL WHERE owner_id=?",$owner);
    }

    public function handle(array $a,string $token):array {
        $this->accounts->resetTelegramBadges();
        if ((is_string($a['op']??null)&&str_starts_with($a['op'],'telegram'))||
            (!$this->accounts->telegramAvailable()&&in_array($a['op']??null,['contacts','showContacts'],true)))
            throw new ApiError(404,'missing');
        $receipt=null;
        if (($a['op']??null)==='contacts') {
            $who=$this->accounts->current($token,false)['user']['id']??'';
            if (!$who) throw new ApiError(401,'profile');
            $id=$a['id']??null;
            if (!is_string($id)||!preg_match('/^[0-9a-f]{32}$/D',$id)) throw new ApiError(400,'fields');
            // Запрос Telegram не удерживает блокировку БД. Повторно проверим все права после ответа.
            $this->accounts->requireAdult($who);
            if ($this->safetyPause()) throw new ApiError(503,'safetyPause');
            $row=$this->accessRow($a,$who,$id);
            $this->checkContactLimit($who,$row['owner_id'],time(),record:false);
            $receipt=$this->accounts->checkTelegramName($row['owner_id']);
        }
        // Сверяем сессию и меняем данные в одной транзакции, включая гонку с удалением.
        $write=in_array($a['op']??null,['save','setPublicAvatar','removeOwnPortrait','stop','stopAll','hideSignature','export','report','restoreHidden','interest',...self::REVIEW_OPS,'contacts','revokeContacts','blockContacts','unblockContacts','showContacts','arrival','feedback','readNotices','subscribe','unsubscribe'],true);
        // Несколько SELECT участников, прав, количества и списка видят один снимок базы.
        return $this->accounts->atomic(fn()=>$this->perform($a,$token,$receipt),$write,$write?$a['op']:'');
    }
    private function perform(array $a,string $token,?string $receipt):array {
        $op=$a['op']??null;
        $user=$this->accounts->current($token,false)['user'];
        $viewer=$user['id']??'';
        // Запрет проверяем в той же транзакции, что и действие. Владелец сохраняет
        // право отказаться от участия, снять публикацию и получить свои данные.
        if (isset($user['ageStatus'])&&!in_array($op,['list','get','avatar','cover','publicProfile','participants',
            'export','stop','stopAll','hideSignature','revokeContacts','blockContacts','unsubscribe','report'],true)
            && !($op==='interest'&&($a['liked']??null)===false)) throw new ApiError(403,'adultRequired');
        if ($op==='removeOwnPortrait') {
            $this->fields($a,['op','profileId','stamp']);
            if (!$viewer) throw new ApiError(401,'profile');
            if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
            if (!is_string($a['stamp']??null)||!$this->hasTable('tvs_portraits')||
                !$this->query('DELETE FROM tvs_portraits WHERE user_id=? AND stamp=?',$viewer,$a['stamp'])->rowCount())
                throw new ApiError(409,'changed');
            return ['removed'=>true];
        }
        if (in_array($op,self::REVIEW_OPS,true)) {
            if (!$viewer) throw new ApiError(401,'profile');
            if (empty($user['moderator'])) throw new ApiError(403,'forbidden');
            if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
            if ($op==='portraits'||$op==='removePortrait') return $this->accounts->reviewPortraits($a);
            if ($op==='incidents'||$op==='incidentAction') {
                $this->incidentSchema();
                return $op==='incidents'?$this->incidents($a):$this->incidentAction($a);
            }
            $this->reviewSchema();
            $this->caseSchema();
            $result=match($op) {
                'caseList'=>$this->caseList($a),
                'caseHistory'=>$this->caseHistory($a),
                'caseAction'=>$this->caseAction($a,$viewer),
                'decide'=>$this->decide($a,$viewer),
                default=>$this->reports($a)
            };
            return in_array($op,['queue','caseList'],true)?$result+['security'=>$this->securitySummary()]:$result;
        }
        if ($op==='pendingFeedback') return $this->pendingFeedback($a,$viewer);
        if (in_array($op,['notices','readNotices','subscribe','unsubscribe'],true)) {
            if (!$viewer) throw new ApiError(401,'profile');
            if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
            if ($op!=='unsubscribe'&&(!$this->meetingNotifications||!$this->accounts->contactsEnabled)) throw new ApiError(503,'paused');
            return $this->notices($a,$viewer,$token);
        }
        // Повторная проверка после сетевого вызова Telegram внутри транзакции выдачи.
        if (in_array($op,['cover','participantAvatar','directions','contacts'],true)&&$this->safetyPause())
            throw new ApiError(503,'safetyPause');
        if ($op==='publicProfile') return $this->publicProfile($a,$viewer);
        if ($op==='restoreHidden') {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->restoreHidden($a,$viewer);
        }
        if ($op==='list' && count($a)!==1) throw new ApiError(400,'fields');
        if ($op==='list') return $this->get($viewer);
        if (in_array($op,['stop','stopAll','hideSignature','export'],true)) {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->personal($a,$viewer,$user['school']);
        }
        if ($op==='save') {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->publish($viewer,$user['school'],$a,$token);
        }
        $id=$a['id']??null;
        if (!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)) throw new ApiError(400,'fields');
        if (in_array($op,['get','avatar','cover'],true)) $this->fields($a,['op','id']);
        if ($op==='participants') return $this->participants($a,$viewer,$id,!isset($user['ageStatus']));
        if ($op==='get') return $this->get($viewer,$id);
        if (in_array($op,['avatar','participantAvatar','cover'],true)) throw new ApiError(404,'missing');
        if (!$viewer) throw new ApiError(401,'profile');
        if ($op==='setPublicAvatar') {
            $this->fields($a,['op','id','profileId','portraitStamp','publicAvatarConsent']);
            if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
            $item=$this->get($viewer,$id);
            if (!$item['mine']) throw new ApiError(404,'missing');
            if (!$item['signatureVisible']) throw new ApiError(409,'changed');
            $this->grantAvatar($id,$viewer,$a);
            return ['avatarVisible'=>true];
        }
        if (in_array($op,['rendezvous','arrival','feedback'],true)) return $this->rendezvous($a,$viewer,$id);
        if ($op==='revokeContacts') return $this->revokeContacts($a,$viewer,$id);
        if ($op==='showContacts') return $this->showContacts($a,$viewer,$id,$token);
        if ($op==='blockContacts'||$op==='unblockContacts') return $this->blockContacts($a,$viewer,$id);
        if ($op==='contacts') return $this->contacts($a,$viewer,$id,$receipt);
        if ($op==='directions') return $this->directions($a,$viewer,$id);
        if (!in_array($op,['interest','report'],true)) throw new ApiError(400,'fields');
        if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $this->fields($a,$op==='interest'?['op','id','profileId','liked','participate','replaceId']:['op','id','profileId','reason']);
        $item=$this->get($viewer,$id);
        if ($op==='interest') return $this->changeInterest($a,$id,$viewer,$item['liked']);
        if ($op==='report' && in_array($a['reason']??null,['Спам или реклама','Подозрительная ссылка или обман','Чужие личные данные','Угрозы или травля','Встреча отменена',self::AGE_REASON,'Другое'],true)) {
            $receipt=$this->fileReport($id,$viewer,$a['reason']);
            $this->hideReported($id,$viewer);
            return $receipt+['hidden'=>true];
        }
        throw new ApiError(400,'fields');
    }
}
