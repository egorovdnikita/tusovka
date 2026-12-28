<?php
declare(strict_types=1);

// Имя и эмодзи берутся из профиля.
final class Board {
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
    private function get(string $viewer,?string $id=null):array {
        $args=[$viewer,time()-1800];
        if ($id!==null) $args[]=$id;
        $rows=$this->query('SELECT m.id,m.title,m.place,m.starts,m.community,m.owner_id,
            m.cover IS NOT NULL AS photo,m.avatar IS NOT NULL AS face,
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
            foreach ($q as $author) $authors[$author['id']]=['name'=>$author['name'],'emoji'=>$author['emoji']];
        }
        $items=[];
        foreach ($all as $r) {
            if (!isset($authors[$r['owner_id']])) continue;
            $local=(int)$r['starts']+32400;
            $items[]=['id'=>$r['id'],'title'=>$r['title'],'place'=>$r['place'],'date'=>gmdate('Y-m-d',$local),
                'time'=>gmdate('H:i',$local),'community'=>$r['community'],'listed'=>true,'version'=>1,
                'mine'=>$r['owner_id']===$viewer,'photo'=>(bool)$r['photo'],'hasAvatar'=>(bool)$r['face'],
                'interest'=>(int)$r['interest'],'liked'=>(bool)$r['liked'],'description'=>'','group'=>'',
                'author'=>$authors[$r['owner_id']]];
        }
        if ($id===null) return $items;
        return $items[0]??throw new ApiError(404,'missing');
    }
    private function publish(string $owner,array $a):array {
        $this->fields($a,['op','profileId','draftId','title','place','date','time','community','pixels','avatar','listed']);
        if (($a['profileId']??null)!==$owner) throw new ApiError(409,'account');
        $draft=$this->text($a['draftId']??null,36);
        if (!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$draft)
            || ($a['listed']??null)!==true) throw new ApiError(400,'fields');
        $title=$this->text($a['title']??null,90);
        $place=$this->text($a['place']??null,120);
        $community=$a['community']??null;
        if (!in_array($community,['all','svfu','agatu','aguikki','ypk','ymk','auto','gagarin','gubin','october','industry','saysar','stroitel','center'],true)) throw new ApiError(400,'fields');
        $local=$this->text($a['date']??null,10).' '.$this->text($a['time']??null,5);
        $start=DateTimeImmutable::createFromFormat('!Y-m-d H:i',$local,new DateTimeZone('+09:00'));
        if (!$start || $start->format('Y-m-d H:i')!==$local) throw new ApiError(400,'date');
        $cover=$this->pixels($a['pixels']??'',256);
        $avatar=$this->pixels($a['avatar']??'',96);
        $this->db->exec('BEGIN IMMEDIATE');
        try {
            $id=$this->query('SELECT id FROM tvs_board_meetings WHERE owner_id=? AND draft_id=?',$owner,$draft)->fetchColumn();
            if (!$id) {
                $now=time();
                if ($start->getTimestamp()<=$now || $start->format('Y-m-d')>gmdate('Y-m-d',$now+32400+90*86400)) throw new ApiError(400,'date');
                if ((int)$this->query('SELECT COUNT(*) FROM tvs_board_meetings WHERE owner_id=? AND created>?',$owner,$now-3600)->fetchColumn()>=20) throw new ApiError(429,'limit');
                $id=bin2hex(random_bytes(16));
                $this->query('INSERT INTO tvs_board_meetings (id,owner_id,draft_id,title,place,starts,created,community,cover,avatar)
                    VALUES(?,?,?,?,?,?,?,?,CAST(? AS BLOB),CAST(? AS BLOB))',$id,$owner,$draft,$title,$place,$start->getTimestamp(),$now,$community,$cover,$avatar);
            }
            $this->db->exec('COMMIT');
        } catch (Throwable $e) {
            $this->db->exec('ROLLBACK');
            throw $e;
        }
        return $this->get($owner,$id);
    }
    public function handle(array $a,string $token):array {
        $op=$a['op']??null;
        $user=$this->accounts->current($token)['user'];
        $viewer=$user['id']??'';
        if ($op==='list' && count($a)!==1) throw new ApiError(400,'fields');
        if ($op==='list') return $this->get($viewer);
        if ($op==='save') {
            if (!$viewer) throw new ApiError(401,'profile');
            return $this->publish($viewer,$a);
        }
        $id=$a['id']??null;
        if (!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)) throw new ApiError(400,'fields');
        if ($op==='get') return $this->get($viewer,$id);
        if ($op==='cover'||$op==='avatar') {
            $field=$op==='cover'?'cover':'avatar';
            $bytes=$this->query("SELECT $field FROM tvs_board_meetings WHERE id=? AND starts>?",$id,time()-1800)->fetchColumn();
            if (!is_string($bytes)) throw new ApiError(404,'missing');
            return ['pixels'=>base64_encode($bytes)];
        }
        if (!$viewer) throw new ApiError(401,'profile');
        $this->get($viewer,$id);
        if ($op==='interest' && is_bool($a['liked']??null)) {
            $this->query($a['liked']?'INSERT INTO tvs_board_reactions VALUES(?,?) ON CONFLICT DO NOTHING':
                'DELETE FROM tvs_board_reactions WHERE meeting_id=? AND member_id=?',$id,$viewer);
            return $this->get($viewer,$id);
        }
        if ($op==='report' && in_array($a['reason']??null,['Спам или реклама','Подозрительная ссылка или обман','Чужие личные данные','Угрозы или травля','Встреча отменена','Другое'],true)) {
            $this->query('INSERT INTO tvs_board_reports(meeting_id,member_id,reason,created) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',$id,$viewer,$a['reason'],time());
            return ['id'=>(int)$this->query('SELECT id FROM tvs_board_reports WHERE meeting_id=? AND member_id=?',$id,$viewer)->fetchColumn()];
        }
        throw new ApiError(400,'fields');
    }
}
