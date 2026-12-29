<?php
declare(strict_types=1);

// Имя и эмодзи берутся из профиля.
final class Board {
    use Moderation, Participation;
    private const COMMUNITIES=['all','svfu','agatu','aguikki','ypk','ymk'];
    private const DISTRICTS=['auto','gagarin','gubin','october','industry','saysar','stroitel','center'];
    public function __construct(private PDO $db, private Accounts $accounts) {}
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
    private function pixels(mixed $str, int $side):?string {
        if ($str==='') return null;
        if (!is_string($str) || strlen($str)!==4*$side*$side ||
            !preg_match('~^[A-Za-z0-9+/]+$~D',$str)) throw new ApiError(400,'image');
        $b=base64_decode($str,true);
        if ($b===false || strlen($b)!==3*$side*$side) throw new ApiError(400,'image');
        return $b;
    }
    // Таблица появляется с первым явно выбранным районом. Чтение не меняет старые базы.
    private function districtColumn():string {
        return $this->hasTable('tvs_board_districts')?
            '(SELECT district FROM tvs_board_districts d WHERE d.meeting_id=m.id) AS district':'NULL AS district';
    }
    // После обновления открытый черновик может повторить тот же район уже в новом формате.
    private static function audience(string $community,?string $district):array {
        return in_array($community,self::DISTRICTS,true)?['all',$community]:[$community,$district];
    }
    private function get(string $viewer,?string $id=null):array {
        $theme=$this->hasTable('tvs_board_themes')?
            '(SELECT theme FROM tvs_board_themes t WHERE t.meeting_id=m.id)':'NULL';
        $args=[];
        $hidden='0';
        if ($viewer!==''&&$this->hasTable('tvs_board_hidden')) {
            $hidden='EXISTS(SELECT 1 FROM tvs_board_hidden h WHERE h.meeting_id=m.id AND h.member_id=?)';
            $args[]=$viewer;
        }
        $args[]=$viewer;
        $args[]=time()-1800;
        if ($id!==null) $args[]=$id;
        $rows=$this->query('SELECT m.id,m.title,m.place,m.starts,m.community,m.owner_id,
            '.$this->districtColumn().','.$theme.' AS theme,'.$hidden.' AS hidden,m.cover IS NOT NULL AS photo,m.avatar IS NOT NULL AS face,
            (SELECT COUNT(*) FROM tvs_board_reactions r WHERE r.meeting_id=m.id) AS interest,
            EXISTS(SELECT 1 FROM tvs_board_reactions r WHERE r.meeting_id=m.id AND r.member_id=?) AS liked
            FROM tvs_board_meetings m
            WHERE m.starts>? '.($id===null?'':'AND m.id=? ').'ORDER BY m.starts,m.id',...$args);
        $all=$rows->fetchAll(PDO::FETCH_ASSOC);
        $authors=[];
        foreach (array_chunk(array_unique(array_column($all,'owner_id')),200) as $ids) {
            $fields=implode(',',array_fill(0,count($ids),'?'));
            $q=$this->db->prepare("SELECT id,name,emoji FROM tvs_email_users WHERE id IN ($fields)");
            $q->execute($ids);
            foreach ($q as $author) $authors[$author['id']]=['name'=>$author['name'],'emoji'=>$author['emoji'],
                'publicId'=>$this->accounts->publicId($author['id'])];
        }
        $items=[];
        foreach ($all as $r) {
            if (!isset($authors[$r['owner_id']])) continue;
            $local=(int)$r['starts']+32400;
            $items[]=['id'=>$r['id'],'title'=>$r['title'],'place'=>$r['place'],'date'=>gmdate('Y-m-d',$local),
                'time'=>gmdate('H:i',$local),'community'=>$r['community'],'listed'=>true,'version'=>1,
                'district'=>$r['district'],'theme'=>$r['theme'],'hidden'=>(bool)$r['hidden'],
                'mine'=>$r['owner_id']===$viewer,'photo'=>(bool)$r['photo'],'hasAvatar'=>(bool)$r['face'],
                'interest'=>(int)$r['interest'],'liked'=>(bool)$r['liked'],'description'=>'','group'=>'',
                'author'=>$authors[$r['owner_id']]];
        }
        if ($id===null) return $items;
        return $items[0]??throw new ApiError(404,'missing');
    }
    private function publish(string $owner,array $a):array {
        $this->fields($a,['op','profileId','draftId','title','place','date','time','community','district','theme','pixels','avatar','avatarRevision','listed']);
        if (($a['profileId']??null)!==$owner) throw new ApiError(409,'account');
        $draft=$this->text($a['draftId']??null,36);
        if (!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$draft)
            || ($a['listed']??null)!==true) throw new ApiError(400,'fields');
        $title=$this->text($a['title']??null,90);
        $place=$this->text($a['place']??null,120);
        $theme=$a['theme']??null;
        if ($theme!==null&&!in_array($theme,['coffee','study','music','games','anime','photo','sport','other'],true))
            throw new ApiError(400,'fields');
        $community=$a['community']??null;
        $district=$a['district']??null;
        $legacy=!array_key_exists('district',$a)&&in_array($community,self::DISTRICTS,true);
        if (!$legacy&&!in_array($community,self::COMMUNITIES,true)) throw new ApiError(400,'fields');
        if ($district!==null&&!in_array($district,self::DISTRICTS,true)) throw new ApiError(400,'fields');
        $local=$this->text($a['date']??null,10).' '.$this->text($a['time']??null,5);
        $start=DateTimeImmutable::createFromFormat('!Y-m-d H:i',$local,new DateTimeZone('+09:00'));
        if (!$start || $start->format('Y-m-d H:i')!==$local) throw new ApiError(400,'date');
        $cover=$this->pixels($a['pixels']??'',256);
        $avatar=$this->pixels($a['avatar']??'',96);
        $prior=$this->query('SELECT id,title,place,community,starts,cover,avatar FROM tvs_board_meetings
            WHERE owner_id=? AND draft_id=?',$owner,$draft)->fetch(PDO::FETCH_ASSOC);
        if ($prior) {
            // После потери ответа идентичный повтор безопасен. Другую редакцию не выдаём за сохранённую.
            $item=$this->get($owner,$prior['id']);
            if (self::audience($prior['community'],$item['district'])!==self::audience($community,$district)
                || [$prior['title'],$prior['place'],(int)$prior['starts'],$prior['cover'],$prior['avatar'],$item['theme']]
                !==[$title,$place,$start->getTimestamp(),$cover,$avatar,$theme]) $item['draftConflict']=true;
            return $item;
        }
        // Прежние клиенты отправляют самостоятельно выбранное изображение без ревизии.
        // Новый клиент ссылается на разрешённую фотографию из серверного профиля.
        if (array_key_exists('avatarRevision',$a)) {
            if ($avatar===null||!is_int($a['avatarRevision'])||$a['avatarRevision']<1) throw new ApiError(400,'fields');
            if ($this->accounts->avatarAcceptedAt($owner,$a['avatarRevision'])===null) throw new ApiError(409,'changed');
        }
        $now=time();
        if ($start->getTimestamp()<=$now || $start->format('Y-m-d')>gmdate('Y-m-d',$now+32400+90*86400)) throw new ApiError(400,'date');
        if ((int)$this->query('SELECT COUNT(*) FROM tvs_board_meetings WHERE owner_id=? AND created>?',$owner,$now-3600)->fetchColumn()>=20) throw new ApiError(429,'limit');
        $id=bin2hex(random_bytes(16));
        $this->query('INSERT INTO tvs_board_meetings (id,owner_id,draft_id,title,place,starts,created,community,cover,avatar)
            VALUES(?,?,?,?,?,?,?,?,CAST(? AS BLOB),CAST(? AS BLOB))',$id,$owner,$draft,$title,$place,$start->getTimestamp(),$now,$community,$cover,$avatar);
        if ($theme!==null) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_themes (
                meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE, theme TEXT NOT NULL)');
            $this->query('INSERT INTO tvs_board_themes(meeting_id,theme) VALUES(?,?)',$id,$theme);
        }
        if ($district!==null) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_districts (
                meeting_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE, district TEXT NOT NULL)');
            $this->query('INSERT INTO tvs_board_districts(meeting_id,district) VALUES(?,?)',$id,$district);
        }
        return $this->get($owner,$id);
    }
    // При откате старый PHP тоже отфильтрует starts=0. Точное время хранится отдельно.
    private function stops():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_stops (
            meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            original_start INTEGER NOT NULL, stopped INTEGER NOT NULL)');
    }

    private function personal(array $a,string $owner):array {
        $op=$a['op'];
        $this->fields($a,$op==='stop'?['op','profileId','id']:['op','profileId']);
        if (($a['profileId']??null)!==$owner) throw new ApiError(409,'account');
        $this->stops();
        if ($op==='export') {
            $hasConsents=$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_registration_consents'")->fetchColumn();
            return [
                'profile'=>$this->query('SELECT name,emoji FROM tvs_email_users WHERE id=?',$owner)->fetch(PDO::FETCH_ASSOC)+array_diff_key($this->accounts->photo($owner),['photo'=>true]),
                'registration'=>$hasConsents?($this->query('SELECT agreement_version,privacy_version,accepted_at
                    FROM tvs_registration_consents WHERE user_id=?',$owner)->fetch(PDO::FETCH_ASSOC)?:null):null,
                'meetings'=>$this->query('SELECT id,title,place,community,'.$this->districtColumn().',created,COALESCE(original_start,starts) AS starts,stopped,
                    avatar IS NOT NULL AS has_avatar,cover IS NOT NULL AS has_photo
                    FROM tvs_board_meetings m LEFT JOIN tvs_board_stops ON meeting_id=m.id WHERE owner_id=? ORDER BY created',$owner)->fetchAll(PDO::FETCH_ASSOC),
                'reactions'=>$this->query('SELECT meeting_id FROM tvs_board_reactions WHERE member_id=?',$owner)->fetchAll(PDO::FETCH_COLUMN),
                'reports'=>$this->query('SELECT id,meeting_id,reason,created FROM tvs_board_reports WHERE member_id=?',$owner)->fetchAll(PDO::FETCH_ASSOC)
            ];
        }
        $args=[$owner,time()-1800];
        $where='owner_id=? AND starts>?';
        if ($op==='stop') {
            $id=$a['id']??null;
            if (!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)) throw new ApiError(400,'fields');
            if (!$this->query('SELECT 1 FROM tvs_board_meetings WHERE id=? AND owner_id=?',$id,$owner)->fetchColumn())
                throw new ApiError(404,'missing');
            $where.=' AND id=?';
            $args[]=$id;
        }
        return $this->stopShowing($where,$args);
    }

    private function stopShowing(string $where,array $args):array {
        $this->query("INSERT INTO tvs_board_stops SELECT id,starts,? FROM tvs_board_meetings WHERE $where",time(),...$args);
        return ['stopped'=>$this->query("UPDATE tvs_board_meetings SET starts=0 WHERE $where",...$args)->rowCount()];
    }

    // Только из транзакции подтверждённого удаления профиля.
    public function eraseOwner(string $owner):void {
        $mine='SELECT id FROM tvs_board_meetings WHERE owner_id=?';
        $this->query("DELETE FROM tvs_board_reactions WHERE member_id=? OR meeting_id IN ($mine)",$owner,$owner);
        $this->query('DELETE FROM tvs_board_reports WHERE member_id=?',$owner);
        $this->stops();
        $this->query("DELETE FROM tvs_board_stops WHERE meeting_id IN ($mine)",$owner);
        foreach (['tvs_board_hidden','tvs_board_themes','tvs_board_districts'] as $table) {
            if ($this->hasTable($table)) $this->query("DELETE FROM $table WHERE meeting_id IN ($mine)",$owner);
        }
        // Чужие жалобы сохраняют номер и причину, но не содержимое публикации и не связь с автором.
        $this->query("DELETE FROM tvs_board_meetings WHERE owner_id=? AND NOT EXISTS
            (SELECT 1 FROM tvs_board_reports WHERE meeting_id=tvs_board_meetings.id)",$owner);
        $this->query("UPDATE tvs_board_meetings SET owner_id='',draft_id=id,title='',place='',community='',
            starts=0,created=0,cover=NULL,avatar=NULL WHERE owner_id=?",$owner);
    }

    public function handle(array $a,string $token):array {
        // Сверяем сессию и меняем данные в одной транзакции, включая гонку с удалением.
        $write=in_array($a['op']??null,['save','stop','stopAll','export','report','restoreHidden','interest','queue','decide'],true);
        // Несколько SELECT участников, прав, количества и списка видят один снимок базы.
        $this->db->exec($write?'BEGIN IMMEDIATE':'BEGIN');
        try {
            $result=$this->perform($a,$token);
            $this->db->exec('COMMIT');
            return $result;
        } catch (Throwable $e) {
            $this->db->exec('ROLLBACK');
            throw $e;
        }
    }
    private function perform(array $a,string $token):array {
        $op=$a['op']??null;
        $user=$this->accounts->current($token,false)['user'];
        $viewer=$user['id']??'';
        if (in_array($op,['queue','decide'],true)) {
            if (!$viewer) throw new ApiError(401,'profile');
            if (empty($user['moderator'])) throw new ApiError(403,'forbidden');
            if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
            $this->reviewSchema();
            return $op==='decide'?$this->decide($a,$viewer):$this->reports($a);
        }
        if ($op==='publicProfile') return $this->publicProfile($a,$viewer);
        if ($op==='restoreHidden') {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->restoreHidden($a,$viewer);
        }
        if ($op==='list' && count($a)!==1) throw new ApiError(400,'fields');
        if ($op==='list') return $this->get($viewer);
        if (in_array($op,['stop','stopAll','export'],true)) {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->personal($a,$viewer);
        }
        if ($op==='save') {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->publish($viewer,$a);
        }
        $id=$a['id']??null;
        if (!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)) throw new ApiError(400,'fields');
        if (in_array($op,['get','avatar','cover'],true)) $this->fields($a,['op','id']);
        if ($op==='participants') return $this->participants($a,$viewer,$id);
        if ($op==='get') return $this->get($viewer,$id);
        if ($op==='cover'||$op==='avatar') {
            $field=$op==='cover'?'cover':'avatar';
            $bytes=$this->query("SELECT $field FROM tvs_board_meetings WHERE id=? AND starts>?",$id,time()-1800)->fetchColumn();
            if (!is_string($bytes)) throw new ApiError(404,'missing');
            return ['pixels'=>base64_encode($bytes)];
        }
        if (!$viewer) throw new ApiError(401,'profile');
        if (!in_array($op,['interest','report'],true)) throw new ApiError(400,'fields');
        if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $this->fields($a,$op==='interest'?['op','id','profileId','liked','participate']:['op','id','profileId','reason']);
        $this->get($viewer,$id);
        if ($op==='interest') return $this->changeInterest($a,$id,$viewer);
        if ($op==='report' && in_array($a['reason']??null,['Спам или реклама','Подозрительная ссылка или обман','Чужие личные данные','Угрозы или травля','Встреча отменена','Другое'],true)) {
            $receipt=$this->fileReport($id,$viewer,$a['reason']);
            $this->hideReported($id,$viewer);
            return $receipt+['hidden'=>true];
        }
        throw new ApiError(400,'fields');
    }
}
