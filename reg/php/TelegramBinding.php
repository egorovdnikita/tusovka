<?php
declare(strict_types=1);

trait TelegramBinding {
    private ?array $telegramBadges=null;

    public function telegramAvailable():bool {
        return $this->contactsEnabled&&$this->bot!==null;
    }
    private function telegramExists():bool {
        return (bool)$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_telegram_links'")->fetchColumn();
    }
    private function telegramSchema():void {
        $this->contactSchema();
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_telegram_challenges (
            challenge TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            session_tag TEXT NOT NULL UNIQUE, consent TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL,
            attempts INTEGER NOT NULL, code_tag TEXT, sealed TEXT, proof_tag TEXT UNIQUE, delivered INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS telegram_expiry ON tvs_telegram_challenges(expires);
            CREATE TABLE IF NOT EXISTS tvs_telegram_links (
            user_id TEXT PRIMARY KEY REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            identity TEXT NOT NULL UNIQUE, handle TEXT NOT NULL UNIQUE, sealed TEXT NOT NULL,
            consent TEXT NOT NULL, accepted INTEGER NOT NULL, saved INTEGER NOT NULL)');
    }
    private function telegramClean(int $now):void {
        if (!$this->telegramExists()) return;
        $this->query('DELETE FROM tvs_telegram_challenges WHERE expires<=?',$now);
        $this->query('DELETE FROM tvs_telegram_links WHERE saved=0 AND NOT EXISTS (
            SELECT 1 FROM tvs_meeting_contacts c JOIN tvs_board_meetings m ON m.id=c.meeting_id
            WHERE c.owner_id=tvs_telegram_links.user_id AND c.tg_tag=tvs_telegram_links.identity AND m.starts>?)',$now-1800);
        $this->telegramBadges=null;
    }
    public function telegramVerified(string $owner,?string $meeting=null):bool {
        if (!$this->telegramAvailable()||$owner==='') return false;
        if ($this->telegramBadges===null) {
            $this->telegramBadges=[];
            if ($this->telegramExists()) {
                $rows=$this->query('SELECT user_id,saved,meeting_id FROM tvs_telegram_links l
                    LEFT JOIN tvs_meeting_contacts c ON l.saved=0 AND c.owner_id=l.user_id AND c.tg_tag=l.identity AND c.consent IN (?,?)
                    LEFT JOIN tvs_board_meetings m ON m.id=c.meeting_id
                    WHERE l.consent IN (?,?) AND (l.saved=1 OR m.starts>?)',
                    self::CONTACTS,self::PRIOR_CONTACTS,self::CONTACTS,self::PRIOR_CONTACTS,time()-1800);
                foreach ($rows as $row) $this->telegramBadges[$row['user_id']][$row['saved']?'profile':$row['meeting_id']]=true;
            }
        }
        return isset($this->telegramBadges[$owner]['profile'])||($meeting!==null&&isset($this->telegramBadges[$owner][$meeting]));
    }
    public function resetTelegramBadges():void { $this->telegramBadges=null; }

    private function requireTelegramOwner(string $token,mixed $owner):void {
        $emailHash=$this->ownerHash($token,$owner);
        $this->requireAdult($owner);
        if ($this->bot->pilot&&($this->operator===''||!hash_equals($this->digest('email',$this->operator),$emailHash)))
            throw new ApiError(503,'telegramUnavailable');
    }

    // Проверка только для владельца в закрытом режиме. Не запускает бота и не выдаёт коды.
    public function telegramStatus(string $token,array $data):array {
        if ($data!==['op'=>'telegramStatus']) throw new ApiError(400,'fields');
        $user=$this->current($token,false)['user']??null;
        if (!$this->telegramAvailable()||!$this->bot->pilot||empty($user['moderator'])) throw new ApiError(403,'forbidden');
        $row=$this->telegramExists()?$this->query('SELECT created,expires,delivered FROM tvs_telegram_challenges
            WHERE owner_id=? AND session_tag=? AND consent=?',$user['id'],$this->digest('session',$token),self::CONTACTS)->fetch(PDO::FETCH_ASSOC):null;
        $state=$row?self::deliveryState((int)$row['delivered']):'none';
        return ['state'=>$state,'created'=>(int)($row['created']??0),'expired'=>$row&&(int)$row['expires']<=time()]+$this->bot->webhookStatus();
    }

    private static function deliveryState(int $value):string {
        return match($value) { 1=>'accepted',-1=>'missingUsername',-2=>'failed',default=>'waiting' };
    }

    public function telegramDelivery(string $token,array $data):array {
        if (!$this->telegramAvailable()) throw new ApiError(503,'telegramUnavailable');
        $owner=$data['profileId']??null;
        $this->requireTelegramOwner($token,$owner);
        $id=$data['challenge']??null;
        if (($data['op']??null)!=='telegramDelivery'||array_diff(array_keys($data),['op','profileId','challenge'])||
            !is_string($id)||!preg_match('/^[0-9a-f]{64}$/D',$id)) throw new ApiError(400,'fields');
        if (!$this->telegramExists()) throw new ApiError(410,'telegramExpired');
        $hash=$this->digest('telegram-start',$id);
        $session=$this->digest('session',$token);
        $read=function()use($hash,$owner,$session){
            $value=$this->query('SELECT delivered FROM tvs_telegram_challenges WHERE challenge=? AND owner_id=?
                AND session_tag=? AND consent=? AND expires>? AND attempts>0 AND proof_tag IS NULL',
                $hash,$owner,$session,self::CONTACTS,time())->fetchColumn();
            if ($value===false) throw new ApiError(410,'telegramExpired');
            return (int)$value;
        };
        $value=$read();
        if ($value===0&&$this->bot->polling) {
            // Не держим транзакцию SQLite во время запроса к Telegram.
            $this->bot->poll(fn(array $update)=>$this->receiveTelegram($update));
            $this->requireTelegramOwner($token,$owner);
            $value=$read();
        }
        return ['state'=>self::deliveryState($value)];
    }

    public function telegramAction(string $token,array $data):array {
        if (!$this->telegramAvailable()) throw new ApiError(503,'telegramUnavailable');
        $result=$this->atomic(function()use($token,$data){
            $owner=$data['profileId']??null;
            $this->requireTelegramOwner($token,$owner);
            $session=$this->digest('session',$token);
            if (($data['op']??null)==='telegramCancel') {
                $id=$data['challenge']??null;
                if (array_diff(array_keys($data),['op','profileId','challenge'])||
                    !is_string($id)||!preg_match('/^[a-f0-9]{64}$/D',$id)) throw new ApiError(400,'fields');
                // Повторная или запоздавшая отмена не раскрывает состояние чужой ссылки,
                // не затрагивает новый запрос в этой вкладке и не отзывает выданное подтверждение.
                if ($this->telegramExists()) $this->query('DELETE FROM tvs_telegram_challenges
                    WHERE challenge=? AND owner_id=? AND session_tag=? AND consent=? AND proof_tag IS NULL',
                    $this->digest('telegram-start',$id),$owner,$session,self::CONTACTS);
                return ['ok'=>true];
            }
            $now=time();
            $this->telegramSchema();
            $this->telegramClean($now);
            if (($data['op']??null)==='telegramStart') {
                if (array_diff(array_keys($data),['op','profileId','contactConsent'])) throw new ApiError(400,'fields');
                if (($data['contactConsent']??null)!==self::CONTACTS) throw new ApiError(422,'consent');
                $this->query('DELETE FROM tvs_telegram_challenges WHERE session_tag=?',$session);
                $id=bin2hex(random_bytes(32));
                $this->query('INSERT INTO tvs_telegram_challenges(challenge,owner_id,session_tag,consent,created,expires,attempts)
                    VALUES(?,?,?,?,?,?,5)',$this->digest('telegram-start',$id),$owner,$session,self::CONTACTS,$now,$now+300);
                return ['url'=>'https://t.me/'.TelegramBot::NAME.'?start='.$id,'challenge'=>$id,'expires'=>($now+300)*1000];
            }
            $id=$data['challenge']??null;
            $code=$data['code']??null;
            if (($data['op']??null)!=='telegramCheck'||array_diff(array_keys($data),['op','profileId','challenge','code'])||
                !is_string($id)||!preg_match('/^[a-f0-9]{64}$/D',$id)||!is_string($code)||!preg_match('/^[0-9]{6}$/D',$code))
                throw new ApiError(400,'telegramCode');
            $hash=$this->digest('telegram-start',$id);
            $row=$this->query('SELECT * FROM tvs_telegram_challenges WHERE challenge=? AND session_tag=? AND owner_id=? AND consent=?
                AND attempts>0 AND proof_tag IS NULL',$hash,$session,$owner,self::CONTACTS)->fetch(PDO::FETCH_ASSOC);
            if (!$row) throw new ApiError(410,'telegramExpired');
            if ((int)$row['delivered']===-1) throw new ApiError(409,'telegramMissing');
            if ((int)$row['delivered']===-2) throw new ApiError(503,'telegramUnavailable');
            if ((int)$row['delivered']!==1) throw new ApiError(422,'telegramCode');
            if (!hash_equals($row['code_tag'],$this->digest('telegram-code:'.$hash,$code))) {
                $this->query('UPDATE tvs_telegram_challenges SET attempts=attempts-1 WHERE challenge=?',$hash);
                return (int)$row['attempts']===1?'telegramExpired':'telegramCode';
            }
            $who=$this->openTelegram($row['sealed'],'pending:'.$hash);
            $this->telegramUnique($owner,$who);
            $proof=bin2hex(random_bytes(32));
            $this->query('UPDATE tvs_telegram_challenges SET proof_tag=?,code_tag=NULL,expires=? WHERE challenge=?',
                $this->digest('telegram-proof',$proof),$now+300,$hash);
            return ['telegram'=>$who['username'],'proof'=>$proof,'expires'=>($now+300)*1000];
        });
        if (is_string($result)) throw new ApiError($result==='telegramExpired'?410:422,$result);
        return $result;
    }

    // Единственный внешний вход. Не принимает операции сайта, cookie или произвольные адреса отправки.
    public function telegramUpdate(mixed $header,array $update):void {
        if (!$this->telegramAvailable()||$this->bot->polling||!$this->bot->authentic($header)) throw new ApiError(403,'forbidden');
        $this->receiveTelegram($update);
    }
    // Только исходящие запросы к Telegram. У задания нет входного HTTP-маршрута.
    public function telegramInbox(int $wait=0):bool {
        if (PHP_SAPI!=='cli'||!$this->telegramAvailable()||!$this->bot->polling||$this->operator==='') return false;
        return $this->bot->poll(fn(array $update)=>$this->receiveTelegram($update),$wait);
    }
    public function telegramMenu():void {
        if (PHP_SAPI!=='cli'||!$this->telegramAvailable()||!$this->bot->polling||$this->operator==='') return;
        $chat=null;
        if ($this->bot->pilot) {
            if (!$this->telegramExists()) return;
            $link=$this->query('SELECT l.user_id,l.sealed FROM tvs_telegram_links l
                JOIN tvs_email_users u ON u.id=l.user_id WHERE l.saved=1 AND l.consent IN (?,?) AND u.email_hash=?',
                self::CONTACTS,self::PRIOR_CONTACTS,$this->digest('email',$this->operator))->fetch(PDO::FETCH_ASSOC);
            if (!$link) return;
            $chat=$this->openTelegram($link['sealed'],'telegram:'.$link['user_id'])['chat'];
        }
        $this->bot->syncMenu($chat);
    }
    private function receiveTelegram(array $update):void {
        $msg=$update['message']??null;
        $chat=$msg['chat']['id']??null;
        if (!is_int($chat)||$chat<1||($msg['chat']['type']??null)!=='private'||($msg['from']['id']??null)!==$chat||
            ($msg['from']['is_bot']??null)!==false||isset($msg['forward_origin'])||isset($msg['forward_date'])||
            isset($msg['via_bot'])||isset($msg['sender_chat'])||!is_string($msg['text']??null)) return;
        if (preg_match('~^/(start|help|privacy)(?:@'.TelegramBot::NAME.')?$~iD',$msg['text'],$parts)) {
            $this->receiveTelegramGuide($chat,strtolower($parts[1]),$update['update_id']??null,$msg['date']??null);
            return;
        }
        if (!preg_match('/^\/start ([0-9a-f]{64})$/D',$msg['text'],$parts)||!$this->telegramExists()) return;
        $hash=$this->digest('telegram-start',$parts[1]);
        if ($this->bot->pilot&&($this->operator===''||!$this->query('SELECT 1 FROM tvs_telegram_challenges c
            JOIN tvs_email_users u ON u.id=c.owner_id WHERE c.challenge=? AND u.email_hash=?',
            $hash,$this->digest('email',$this->operator))->fetchColumn())) return;
        $username=$msg['from']['username']??null;
        $code=TelegramBot::validName($username)?sprintf('%06d',random_int(0,999999)):null;
        $sealed=$code===null?null:$this->sealContacts(['chat'=>$chat,'username'=>$username],'pending:'.$hash);
        $won=$this->query('UPDATE tvs_telegram_challenges SET delivered=2
            WHERE challenge=? AND consent=? AND expires>? AND delivered=0 AND attempts>0
            AND EXISTS (SELECT 1 FROM tvs_email_sessions s JOIN tvs_email_users u ON u.email_hash=s.email_hash
                WHERE s.digest=tvs_telegram_challenges.session_tag AND u.id=tvs_telegram_challenges.owner_id AND s.expires>?)',
            $hash,self::CONTACTS,time(),time());
        if (!$won->rowCount()) return;
        $expires=$this->query('SELECT expires FROM tvs_telegram_challenges WHERE challenge=? AND delivered=2',$hash)->fetchColumn();
        if (!$expires||$expires<=time()) return;
        try {$this->bot->send($chat,$code,(int)$expires);}
        catch (Throwable) {
            $this->query('UPDATE tvs_telegram_challenges SET delivered=-2 WHERE challenge=? AND delivered=2',$hash);
            if (!$this->bot->polling) throw new ApiError(503,'telegramUnavailable');
            return;
        }
        $this->query('UPDATE tvs_telegram_challenges SET sealed=?,code_tag=?,delivered=?
            WHERE challenge=? AND delivered=2 AND expires>?',$sealed,
            $code===null?null:$this->digest('telegram-code:'.$hash,$code),$code===null?-1:1,$hash,time());
    }
    private function receiveTelegramGuide(int $chat,string $command,mixed $id,mixed $date):void {
        $now=time();
        if (!is_int($id)||$id<0||!is_int($date)||$date<=$now-300||$date>$now+30) return;
        if ($this->bot->pilot&&($this->operator===''||!$this->telegramExists()||
            !$this->query('SELECT 1 FROM tvs_telegram_links l JOIN tvs_email_users u ON u.id=l.user_id
                WHERE l.identity=? AND l.saved=1 AND l.consent IN (?,?) AND u.email_hash=?',
                $this->digest('telegram-id',(string)$chat),self::CONTACTS,self::PRIOR_CONTACTS,$this->digest('email',$this->operator))->fetchColumn())) return;
        try {
            // Ответ не создаёт попытку привязки. Сетевой повтор одной команды не отправляет её второй раз.
            $this->takeLimit($this->digest('telegram-guide-update',(string)$id),1,360);
            $this->takeLimit($this->digest('telegram-guide-chat',(string)$chat),6);
            $this->bot->guide($chat,$command);
        } catch (ApiError) {
            // Заблокированный бот, дубль или лимит чата не останавливают выдачу кодов в той же пачке.
        }
    }
    private function telegramUnique(string $owner,array $who):array {
        $tag=$this->digest('telegram-id',(string)$who['chat']);
        $name=$this->digest('telegram-username',strtolower($who['username']));
        if ($this->query('SELECT 1 FROM tvs_telegram_links WHERE user_id<>? AND (identity=? OR handle=?)',
            $owner,$tag,$name)->fetchColumn()) throw new ApiError(409,'telegramTaken');
        return [$tag,$name];
    }
    private function openTelegram(string $sealed,string $context):array {
        $fields=$this->openContacts($sealed,$context);
        if (!is_int($fields['chat']??null)||!TelegramBot::validName($fields['username']??null)) throw new ApiError(503,'telegramUnavailable');
        return $fields;
    }
    private function telegramLink(string $owner):?array {
        if (!$this->telegramExists()) return null;
        return $this->query('SELECT * FROM tvs_telegram_links WHERE user_id=? AND consent IN (?,?)',$owner,self::CONTACTS,self::PRIOR_CONTACTS)->fetch(PDO::FETCH_ASSOC)?:null;
    }
    // Только в памяти до конца транзакции. В ответ сайта и в БД адрес доставки не добавляется.
    private ?array $telegramReceipt=null;

    // Вызов внутри транзакции записи профиля или встречи. Откат возвращает и право повтора.
    private function confirmTelegram(string $owner,string $token,string $username,mixed $proof,bool $save,bool $editing):string {
        if (!$this->telegramAvailable()||!$this->telegramExists()) throw new ApiError(409,'telegramRequired');
        $this->requireTelegramOwner($token,$owner);
        $this->telegramClean(time());
        $link=$this->telegramLink($owner);
        if ($proof===null&&!$editing&&$link&&$link['saved']&&
            hash_equals($link['handle'],$this->digest('telegram-username',strtolower($username)))) return $link['identity'];
        if (!is_string($proof)||!preg_match('/^[0-9a-f]{64}$/D',$proof)) throw new ApiError(409,'telegramRequired');
        $row=$this->query('SELECT challenge,sealed,created FROM tvs_telegram_challenges WHERE owner_id=? AND session_tag=? AND proof_tag=?
            AND expires>? AND consent=?',$owner,$this->digest('session',$token),$this->digest('telegram-proof',$proof),
            time(),self::CONTACTS)->fetch(PDO::FETCH_ASSOC);
        if (!$row) throw new ApiError(409,'telegramExpired');
        $who=$this->openTelegram($row['sealed'],'pending:'.$row['challenge']);
        if ($who['username']!==$username) throw new ApiError(409,'telegramRequired');
        [$tag,$handle]=$this->telegramUnique($owner,$who);
        if ($link&&($link['identity']!==$tag||$link['handle']!==$handle)) {
            if (!$editing) throw new ApiError(409,'contactsChanged');
            $this->query('DELETE FROM tvs_meeting_contacts WHERE owner_id=? AND consent IN (?,?)',$owner,self::CONTACTS,self::PRIOR_CONTACTS);
        }
        $this->query('DELETE FROM tvs_telegram_challenges WHERE challenge=?',$row['challenge']);
        $saved=$save||!empty($link['saved']);
        $this->query('INSERT INTO tvs_telegram_links(user_id,identity,handle,sealed,consent,accepted,saved) VALUES(?,?,?,?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET identity=excluded.identity,handle=excluded.handle,sealed=excluded.sealed,
                consent=excluded.consent,accepted=excluded.accepted,saved=excluded.saved',
            $owner,$tag,$handle,$this->sealContacts($who,'telegram:'.$owner),self::CONTACTS,$row['created'],(int)$saved);
        if (empty($link['saved'])||$link['identity']!==$tag||$link['handle']!==$handle)
            $this->telegramReceipt=[$who['chat'],$saved];
        $this->telegramBadges=null;
        return $tag;
    }
    private function unlinkTelegram(string $owner):void {
        if (!$this->telegramExists()) return;
        $this->query('DELETE FROM tvs_meeting_contacts WHERE owner_id=? AND consent IN (?,?)',$owner,self::CONTACTS,self::PRIOR_CONTACTS);
        $this->query('DELETE FROM tvs_telegram_links WHERE user_id=?',$owner);
        $this->query('DELETE FROM tvs_telegram_challenges WHERE owner_id=?',$owner);
        $this->telegramBadges=null;
    }
    // Проверка имени идёт вне транзакции, без передачи идентификатора участника или данных встречи.
    public function checkTelegramName(string $owner):string {
        $link=$this->telegramLink($owner);
        if (!$this->telegramAvailable()||!$link) throw new ApiError(409,'telegramRequired');
        $who=$this->openTelegram($link['sealed'],'telegram:'.$owner);
        if (!$this->bot->matches($who['chat'],$who['username'])) {
            $this->atomic(function()use($owner,$link){
                $current=$this->telegramLink($owner);
                if ($current&&hash_equals($current['sealed'],$link['sealed'])) {
                    $before=$this->ownContacts($owner);
                    $this->unlinkTelegram($owner);
                    $this->writeProfileContacts($owner,$before,self::NO_CONTACTS);
                }
            });
            throw new ApiError(409,'telegramRequired');
        }
        return $link['sealed'];
    }
    public function sameTelegramLink(string $owner,string $receipt):bool {
        $link=$this->telegramLink($owner);
        return $link&&hash_equals($link['sealed'],$receipt);
    }
}
