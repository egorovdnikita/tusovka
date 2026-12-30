<?php
declare(strict_types=1);

trait Participation {
    private const MAX_ACTIVE=2;
    private const MAX_PER_DAY=2;
    private const YAKUTSK_OFFSET=9*3600;

    private function hasTable(string $table):bool {
        return (bool)$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",$table)->fetchColumn();
    }

    // День нового отклика определяется на сервере. Старым анонимным откликам
    // без времени записи не приписываем сегодняшнюю дату.
    private function prepareJoinDays(int $today):void {
        if (!$this->hasTable('tvs_board_join_days')) {
            $this->db->exec('CREATE INDEX IF NOT EXISTS reactions_by_member ON tvs_board_reactions(member_id,meeting_id);
                CREATE TABLE tvs_board_join_days (
                    member_id TEXT NOT NULL, meeting_id TEXT NOT NULL, day INTEGER NOT NULL,
                    PRIMARY KEY(member_id,meeting_id),
                    FOREIGN KEY(meeting_id,member_id) REFERENCES tvs_board_reactions(meeting_id,member_id) ON DELETE CASCADE
                ); CREATE INDEX join_days_expiry ON tvs_board_join_days(day)');
            if ($this->hasTable('tvs_board_participants')) {
                $this->query('INSERT INTO tvs_board_join_days(member_id,meeting_id,day)
                    SELECT member_id,meeting_id,? FROM tvs_board_participants WHERE confirmed_at>=? AND confirmed_at<?',
                    $today,$today,$today+86400);
            }
        }
        $this->query('DELETE FROM tvs_board_join_days WHERE day<?',$today);
    }

    // Board::handle уже получил блокировку записи. Проверка, возможный отказ от
    // прежней встречи и подтверждение новой откатываются вместе при любой ошибке.
    private function reserveParticipation(string $viewer,?string $replace,int $now,int $today):?array {
        $this->prepareJoinDays($today);
        $hidden=$this->hasTable('tvs_board_hidden')?
            'EXISTS(SELECT 1 FROM tvs_board_hidden h WHERE h.meeting_id=r.meeting_id AND h.member_id=r.member_id)':'0';
        $rows=$this->query('SELECT m.id,m.starts,m.title,d.day,'.$hidden.' AS hidden
            FROM tvs_board_reactions r JOIN tvs_board_meetings m ON m.id=r.meeting_id
            LEFT JOIN tvs_board_join_days d ON d.meeting_id=r.meeting_id AND d.member_id=r.member_id
            WHERE r.member_id=? AND m.starts>0 AND m.starts>=? ORDER BY m.starts,m.id',
            $viewer,$today-1800);
        $active=[];
        $daily=0;
        foreach ($rows as $row) {
            $joinedToday=(int)$row['day']===$today;
            // Завершение через 30 минут после начала. Запись накануне тоже
            // занимает дневное место, если встреча завершилась сегодня.
            $finished=(int)$row['starts']<=$now-1800;
            if ($joinedToday||$finished) $daily++;
            if ($finished) continue;
            $active[$row['id']]=['id'=>$row['id'],'title'=>$row['hidden']?null:$row['title'],
                'starts'=>(int)$row['starts'],'today'=>$joinedToday];
        }
        $full=count($active)>=self::MAX_ACTIVE;
        $used=$daily>=self::MAX_PER_DAY;
        $options=array_filter($active,static fn($row)=>!$used||$row['today']);
        $leaveOnly=count($active)>self::MAX_ACTIVE||$daily>self::MAX_PER_DAY;
        if ($replace!==null) {
            if ((!$full&&!$used)||!isset($options[$replace])||$leaveOnly)
                throw new ApiError(409,'staleInterest');
            $this->query('DELETE FROM tvs_board_reactions WHERE member_id=? AND meeting_id=?',$viewer,$replace);
            return $this->get($viewer,$replace);
        }
        // Если за день уже завершились две встречи, отказ от активной не поможет.
        if ($used&&$daily-count($options)>=self::MAX_PER_DAY)
            throw new ApiError(429,'dayLimit',$today+86400-$now);
        if ($full||$used) {
            $choices=[];
            foreach ($options as $row) {
                $local=$row['starts']+self::YAKUTSK_OFFSET;
                $choices[]=['id'=>$row['id'],'title'=>$row['title'],'date'=>gmdate('Y-m-d',$local),
                    'time'=>gmdate('H:i',$local)];
            }
            throw new ApiError(409,'activeLimit',0,['meetings'=>$choices,'daily'=>$used&&count($options)<self::MAX_PER_DAY,
                'leaveOnly'=>$leaveOnly]);
        }
        return null;
    }

    private function changeInterest(array $input,string $meeting,string $viewer,bool $alreadyJoined):array {
        $liked=$input['liked']??null;
        $public=$input['participate']??false;
        if (!is_bool($liked)||!is_bool($public)) throw new ApiError(400,'fields');
        $replace=$input['replaceId']??null;
        if (array_key_exists('replaceId',$input)&&(!$liked||!$public||!is_string($replace)||
            !preg_match('/^[a-f0-9]{32}$/D',$replace)||$replace===$meeting)) throw new ApiError(400,'fields');
        if (!$liked) {
            // Внешний ключ снимает и публичное участие в той же транзакции.
            $this->query('DELETE FROM tvs_board_reactions WHERE meeting_id=? AND member_id=?',$meeting,$viewer);
            return $this->get($viewer,$meeting);
        }
        $now=time();
        $previous=null;
        if (!$alreadyJoined) {
            $today=intdiv($now+self::YAKUTSK_OFFSET,86400)*86400-self::YAKUTSK_OFFSET;
            $previous=$this->reserveParticipation($viewer,$replace,$now,$today);
            $this->query('INSERT INTO tvs_board_reactions(meeting_id,member_id) VALUES(?,?)',$meeting,$viewer);
            $this->query('INSERT INTO tvs_board_join_days(member_id,meeting_id,day) VALUES(?,?,?)',$viewer,$meeting,$today);
        }
        if ($public) {
            // Старые отклики влияют только на счётчик. Список раскрывает лишь новые подтверждения.
            // Старая версия может по-прежнему писать в исходную таблицу из двух колонок.
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_participants (
                meeting_id TEXT NOT NULL, member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
                position INTEGER NOT NULL, public_id TEXT NOT NULL, confirmed_at INTEGER NOT NULL, privacy_version TEXT NOT NULL,
                PRIMARY KEY (meeting_id,member_id), UNIQUE(meeting_id,position),
                FOREIGN KEY(meeting_id,member_id) REFERENCES tvs_board_reactions(meeting_id,member_id) ON DELETE CASCADE
            ); CREATE INDEX IF NOT EXISTS participants_by_profile ON tvs_board_participants(public_id)');
            $this->query('INSERT INTO tvs_board_participants(meeting_id,member_id,position,public_id,confirmed_at,privacy_version)
                SELECT ?,?,COALESCE(MAX(position),0)+1,?,?,? FROM tvs_board_participants WHERE meeting_id=?
                ON CONFLICT(meeting_id,member_id) DO NOTHING',
                $meeting,$viewer,$this->accounts->publicId($viewer),$now,$this->accounts->privacyVersion(),$meeting);
        }
        $result=$this->get($viewer,$meeting);
        if ($previous!==null) $result['previous']=$previous;
        return $result;
    }

    // Данные об авторе и подписанный ключ фотографии выдаём только внутри общей встречи.
    private function viewerAllowed(string $viewer):bool {
        if ($viewer==='') return false;
        $age=$this->accounts->ageRecord($viewer);
        return isset($age['confirmed_at'])&&!isset($age['restricted_at']);
    }

    private function authorPhoto(string $meeting,string $viewer,bool $bytes=false):array {
        if (!$this->participantPhotoTables()) return [];
        $row=$this->query('SELECT m.owner_id AS id,0 AS position,c.photo_revision'.($bytes?',f.jpeg':'').'
            FROM tvs_board_meetings m JOIN tvs_profile_photos f ON f.user_id=m.owner_id
            JOIN tvs_avatar_consents c ON c.user_id=f.user_id AND c.photo_revision=f.revision
            WHERE m.id=? AND f.jpeg IS NOT NULL AND (c.avatar_version IN (?,?) OR
                (c.avatar_version=? AND m.created>=c.accepted_at))',
            $meeting,Accounts::AVATAR,Accounts::V17_AVATAR,Accounts::PREVIOUS_SHARED_AVATAR)->fetch(PDO::FETCH_ASSOC);
        if (!$row) return [];
        return ['photoKey'=>$this->participantPhotoKey($row,$viewer,$meeting),'avatarMeeting'=>$meeting]+
            ($bytes?['jpeg'=>$row['jpeg']]:[]);
    }

    // Одна проверка для уточнений адреса и аватаров. Один старый отклик права не даёт.
    private function meetingMember(string $id,string $viewer,string $owner):bool {
        if ($viewer==='') return false;
        if ($viewer===$owner) return true;
        return $this->hasTable('tvs_board_participants')&&
            $this->query('SELECT 1 FROM tvs_board_participants p JOIN tvs_board_reactions r
                ON r.meeting_id=p.meeting_id AND r.member_id=p.member_id
                WHERE p.meeting_id=? AND p.member_id=?',$id,$viewer)->fetchColumn()&&
            !$this->query('SELECT 1 FROM tvs_board_reports WHERE meeting_id=? AND member_id=?',$id,$viewer)->fetchColumn()&&
            !($this->hasTable('tvs_board_hidden')&&$this->query('SELECT 1 FROM tvs_board_hidden WHERE meeting_id=? AND member_id=?',$id,$viewer)->fetchColumn())&&
            !($this->hasTable('tvs_contact_blocks')&&$this->query('SELECT 1 FROM tvs_contact_blocks WHERE owner_id=? AND member_id=?',$owner,$viewer)->fetchColumn());
    }

    private function photoAccess(string $meeting,string $viewer,int $cutoff):bool {
        if (!$viewer) return false;
        $owner=$this->query('SELECT owner_id FROM tvs_board_meetings WHERE id=? AND starts>?',$meeting,$cutoff)->fetchColumn();
        return $owner&&$this->meetingMember($meeting,$viewer,$owner);
    }

    // В списке достаточно номера версии. За JPEG обращаемся только после проверки прав.
    // Личные фото и согласия на показ лишь из публикации здесь не подходят.
    private const PHOTO_JOIN=' LEFT JOIN tvs_profile_photos f ON f.user_id=p.member_id
        LEFT JOIN tvs_avatar_consents c ON c.user_id=f.user_id AND c.photo_revision=f.revision
        AND c.avatar_version IN (?,?,?) AND f.jpeg IS NOT NULL';

    private function participantPhotoTables():bool {
        return $this->hasTable('tvs_profile_photos')&&$this->hasTable('tvs_avatar_consents');
    }

    private function participantPhotoKey(array $row,string $viewer,string $meeting):string {
        if (empty($row['photo_revision'])) return '';
        return $row['position'].'.'.$this->accounts->publicId(
            'participant-profile-v1:'.$meeting.':'.$viewer.':'.$row['id'].':'.$row['photo_revision']);
    }

    private function participantRow(array $row,string $viewer,string $meeting):array {
        $key=$this->participantPhotoKey($row,$viewer,$meeting);
        $person=['publicId'=>'row-'.$row['position'],'name'=>$row['name'],
            'emoji'=>$row['emoji'],'mine'=>$row['id']===$viewer];
        if ($this->accounts->telegramVerified($row['id'])) $person['telegramVerified']=true;
        if ($key!=='') $person['photoKey']=$key;
        return $person;
    }

    private function participantAvatar(array $a,string $viewer,string $meeting):array {
        if (!$viewer) throw new ApiError(401,'profile');
        $this->fields($a,['op','id','photoKey']);
        $key=$a['photoKey']??null;
        if (!is_string($key)||!preg_match('/^(0|[1-9][0-9]{0,17})[.][a-f0-9]{32}$/D',$key,$match))
            throw new ApiError(400,'fields');
        if (!$this->photoAccess($meeting,$viewer,time()-1800)) throw new ApiError(403,'forbidden');
        if ($match[1]==='0') {
            $photo=$this->authorPhoto($meeting,$viewer,true);
            if (!$photo||!hash_equals($photo['photoKey'],$key)) throw new ApiError(404,'missing');
            return ['jpeg'=>base64_encode($photo['jpeg'])];
        }
        if (!$this->hasTable('tvs_board_participants')||!$this->participantPhotoTables()) throw new ApiError(404,'missing');
        $row=$this->query('SELECT p.member_id AS id,p.position,c.photo_revision,f.jpeg FROM tvs_board_participants p'.
            self::PHOTO_JOIN.' WHERE p.meeting_id=? AND p.position=? AND c.user_id IS NOT NULL',
            Accounts::AVATAR,Accounts::V17_AVATAR,Accounts::PREVIOUS_SHARED_AVATAR,$meeting,(int)$match[1])->fetch(PDO::FETCH_ASSOC);
        if (!$row||!hash_equals($this->participantPhotoKey($row,$viewer,$meeting),$key))
            throw new ApiError(404,'missing');
        return ['jpeg'=>base64_encode($row['jpeg'])];
    }

    private function participants(array $a,string $viewer,string $meeting,bool $adult):array {
        $this->fields($a,['op','id','cursor']);
        $cursor=$a['cursor']??0;
        if (!is_int($cursor)||$cursor<0) throw new ApiError(400,'fields');
        $item=$this->get($viewer,$meeting);
        $out=['participants'=>[],'interest'=>$item['interest'],'liked'=>$item['liked'],
            'anonymous'=>$item['interest'],'next'=>null];
        if (!$adult||!$this->photoAccess($meeting,$viewer,time()-1800)) {
            // Даже курсор, число старых откликов и отметки профилей не выдаём.
            $out['anonymous']=0;
            return $out;
        }
        if (!$item['interest']||!$this->hasTable('tvs_board_participants')) return $out;
        $out['anonymous']-=(int)$this->query('SELECT COUNT(*) FROM tvs_board_participants WHERE meeting_id=?',
            $meeting)->fetchColumn();
        $manage=$item['mine']&&$this->accounts->contactsEnabled;
        // До первой блокировки или привязки Telegram таблица может отсутствовать.
        $withBlocks=$manage&&$this->hasTable('tvs_contact_blocks');
        $blocked=$withBlocks?',(SELECT b.blocked FROM tvs_contact_blocks b WHERE b.owner_id=? AND b.member_id=p.member_id) AS blocked':'';
        $out['participantPhotos']=true;
        $withPhotos=!$this->safetyPause()&&$this->participantPhotoTables();
        $revision=$withPhotos?',c.photo_revision':'';
        $people='SELECT u.id,u.name,u.emoji,p.position'.$revision.$blocked.' FROM tvs_board_participants p
            JOIN tvs_email_users u ON u.id=p.member_id'.
            ($withPhotos?self::PHOTO_JOIN:'').' WHERE p.meeting_id=?';
        $args=[];
        if ($withBlocks) $args[]=$viewer;
        if ($withPhotos) array_push($args,Accounts::AVATAR,Accounts::V17_AVATAR,Accounts::PREVIOUS_SHARED_AVATAR);
        array_push($args,$meeting,$viewer);
        if (!$cursor&&$item['liked']) {
            $self=$this->query($people.' AND p.member_id=?',...$args)->fetch(PDO::FETCH_ASSOC);
            if ($self) $out['participants'][]=$this->participantRow($self,$viewer,$meeting);
        }
        $args[]=$cursor;
        $rows=$this->query($people.' AND p.member_id<>? AND p.position>? ORDER BY p.position LIMIT 31',...$args);
        foreach ($rows as $row) {
            if (count($out['participants'])===30) {
                $out['next']=$cursor;
                break;
            }
            $person=$this->participantRow($row,$viewer,$meeting);
            if ($manage) {
                $person['blockId']=$this->accounts->contactBlockId($meeting,$row['id'],(int)$row['position'],(int)($row['blocked']??0));
                $person['blocked']=!empty($row['blocked']);
            }
            $out['participants'][]=$person;
            $cursor=(int)$row['position'];
        }
        return $out;
    }

    private function publicProfile(array $a,string $viewer):array {
        $this->fields($a,['op','publicId']);
        $key=$a['publicId']??null;
        if (!is_string($key)||!preg_match('/^[a-f0-9]{32}$/D',$key)) throw new ApiError(400,'fields');
        if (!$this->viewerAllowed($viewer)) throw new ApiError(404,'missing');
        // Старый publicId сам по себе больше не открывает ни автора, ни его другие встречи.
        foreach ($this->get($viewer) as $item) {
            if (($item['author']['publicId']??null)!==$key) continue;
            $person=$item['author'];
            // Отметка за разовое подтверждение относится только к карточке встречи.
            if (isset($person['telegramVerified'])) {
                $owner=$this->query('SELECT owner_id FROM tvs_board_meetings WHERE id=?',$item['id'])->fetchColumn();
                if (!$owner||!$this->accounts->telegramVerified($owner)) unset($person['telegramVerified']);
            }
            return $person+['mine'=>$item['mine']];
        }
        throw new ApiError(404,'missing');
    }
}
