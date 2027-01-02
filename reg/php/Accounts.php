<?php
declare(strict_types=1);

final class ApiError extends RuntimeException {
    public function __construct(int $status, string $reason, public int $retryAfter = 0,
                                public ?array $choices = null) {
        parent::__construct($reason, $status);
    }
}

final class Accounts {
    use AdultAccess, RequestLimits, ProfileAppearance, Portraits;
    // При изменении списка сбрасываем только одноразовые коды и незавершённую регистрацию.
    // Основные сессии и контрольные значения адресов сохраняют прежний формат.
    private const MAIL_DOMAINS = __MAIL_DOMAINS__;
    private const LOGIN_FORMAT = '__LOGIN_MAIL_POLICY__:';
    private const COMMUNITIES=['all','__SCHOOL_IDS__'];
    public const AGREEMENT = '__AGREEMENT_VERSION__';
    public const PRIVACY = '__PRIVACY_VERSION__';
    public const V17_AVATAR = '__V17_AVATAR__';
    public const PREVIOUS_SHARED_AVATAR = '__V16_AVATAR__';
    public const AVATAR = '__AVATAR_VERSION__';
    public const PUSH_CONSENT = '__PUSH_CONSENT__';

    // Имя флага сохранено для совместимости. Он означает готовность текущей редакции документов.
    public const CONTACTS='__CONTACTS_VERSION__';
    public function agreementVersion():string {
        return $this->contactsEnabled?'__CONTACTS_AGREEMENT__':self::AGREEMENT;
    }
    public function privacyVersion():string {
        return $this->contactsEnabled?'__CONTACTS_PRIVACY__':self::PRIVACY;
    }
    private function withContacts(array $result):array {
        if ($this->contactsEnabled) $result['contactsEnabled']=true;
        return $result;
    }
    public function prepareContactBlocks():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_contact_blocks (
            owner_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            blocked INTEGER NOT NULL, PRIMARY KEY(owner_id,member_id))');
    }
    // Идентификатор годится только для конкретной строки в списке одной встречи.
    public function contactBlockId(string $meeting,string $member,int $position,int $blocked=0):string {
        return $position.'.'.$this->digest('block:'.$meeting.':'.$position.($blocked?':restore:'.$blocked:''),$member);
    }

    // На хостинге реквизиты подставлены в отдельный файл вне пакета GitHub.
    public static function documentsMatch(string $html,bool $contacts=false,bool $previous=false): bool {
        if (!preg_match('~<dt>Самозанятый</dt><dd>([^<]+)</dd>~u',$html,$person) ||
            !preg_match('~<dt>Электронная почта</dt><dd><a href="mailto:([^"]+@[^"]+)">~u',$html,$email)) return false;
        $versions=$contacts?['agreement'=>'__CONTACTS_AGREEMENT__','privacy'=>'__CONTACTS_PRIVACY__','contacts'=>self::CONTACTS]:
            ['agreement'=>self::AGREEMENT,'privacy'=>self::PRIVACY];
        if ($contacts && $previous) $versions=['agreement'=>'__V28_AGREEMENT__','privacy'=>'__V28_PRIVACY__','contacts'=>'__V28_CONTACTS__'];
        $versions['avatar']=$contacts?($previous?'__V28_AVATAR__':self::AVATAR):'__V12_AVATAR__';
        foreach ($versions as $id=>$version) {
            if (preg_match_all('~<section id="'.$id.'".*?</section>~s',$html,$sections)!==1) return false;
            $text=str_replace([$person[1],$email[1],"\r\n"],['__NAME__','__EMAIL__',"\n"],$sections[0][0]);
            if (hash('sha256',$text)!==$version) return false;
        }
        return true;
    }

    // Без закреплённого контакта оператора прав модератора нет.
    public static function operator(string $html,string $pin):string {
        if (!preg_match('/^[a-f0-9]{64}$/D',$pin) ||
            !preg_match('~<dt>Электронная почта</dt><dd><a href="mailto:([^"]+@[^"]+)">~u',$html,$match))
            return '';
        $address=strtolower(trim($match[1]));
        return hash_equals($pin,hash('sha256',$address))?$address:'';
    }

    public function __construct(
        private PDO $db, private string $pepper, private int $limit, private Closure $send, private string $operator='',
        public readonly bool $contactsEnabled=false
    ) {
        if (strlen($pepper) < 32 || $limit < 1) throw new RuntimeException();
    }

    private function digest(string $key, string $value): string {
        return hash_hmac('sha256', $key.chr(0).$value, $this->pepper);
    }

    // Публичная ссылка на профиль не содержит идентификатора владельца, почты или токена.
    public function publicId(string $id):string {
        return substr($this->digest('public-profile-v1',$id),0,32);
    }

    private function query(string $sql, ...$args): PDOStatement {
        $q = $this->db->prepare($sql);
        $q->execute($args);
        return $q;
    }

    // Профиль и встреча используют одну границу транзакции. Не держим SQLite во время отправки.
    public function atomic(Closure $action,bool $write=true,string $operation='',?int $clock=null,bool $archive=false): mixed {
        $audit=$write&&!$archive;
        if ($audit&&(int)$this->db->query('PRAGMA temp_store')->fetchColumn()!==2)
            $this->db->exec('PRAGMA temp_store=MEMORY');
        $this->db->exec($write?'BEGIN IMMEDIATE':'BEGIN');
        try {
            if ($audit) DeletionLog::begin($this->db);
            $result = $action();
            if ($audit) DeletionLog::finish($this->db,$this->pepper,$clock??time(),$operation);
            $this->db->exec('COMMIT');
        } catch (Throwable $e) {
            $this->db->exec('ROLLBACK');
            throw $e;
        }
        return $result;
    }

    public function cleanup(?int $now=null): void {
        $now??=time();
        $this->query('DELETE FROM tvs_email_sends WHERE sent <= ?', $now-86400);
        foreach (['tvs_email_sessions','tvs_email_challenges'] as $table)
            $this->query("DELETE FROM $table WHERE expires <= ?", $now);
    }

    // Одна каноническая форма для доставки, лимитов и поиска. Никаких имён и списков получателей.
    public static function address(mixed $value): string {
        if (!is_string($value) || preg_match('/[\x00-\x1f\x7f]/',$value)) throw new ApiError(400,'email');
        $email=strtolower(trim($value));
        if (in_array($email,['noreply@__REG_HOST__','webmaster@__REG_HOST__'],true) || strlen($email)>254 || !preg_match('/^[a-z0-9][a-z0-9._+%-]{0,63}@[a-z0-9.-]+[.][a-z]{2,63}$/D',$email)
            || !filter_var($email,FILTER_VALIDATE_EMAIL)) throw new ApiError(400,'email');
        return $email;
    }

    // Ранее созданный профиль может использовать другую почту. Не запрещаем
    // владельцу видеть её в открытой сессии, но не отправляем на неё письма.
    public static function codeAddress(mixed $value):string {
        $email=self::address($value);
        if (!in_array(explode('@',$email,2)[1],self::MAIL_DOMAINS,true)) throw new ApiError(422,'emailDomain');
        return $email;
    }

    public function start(array $data,string $ip,string $token=''):array {
        if (array_diff(array_keys($data),['email','editProfileId'])) throw new ApiError(400,'email');
        $address=self::codeAddress($data['email']??null);
        if (array_key_exists('editProfileId',$data))
            return $this->challenge($address,$ip,'edit',$token,$data['editProfileId']);
        return $this->challenge($address,$ip,'login');
    }

    private function challenge(string $address,string $ip,string $purpose,string $session='',mixed $owner=null):array {
        $addr = inet_pton($ip);
        if (!$addr) throw new ApiError(503, 'unavailable');
        $emailHash = $this->digest('email', $address);
        $source = $this->digest('ip', $addr);
        // Пространства идентификаторов не пересекаются, в том числе со старыми версиями verify.
        $id = ($purpose==='login'?'':$purpose.'-').bin2hex(random_bytes(32));
        $code = sprintf('%06d', random_int(0, 999999));
        $expires=$this->atomic(function () use ($id,$code,$emailHash,$source,$purpose,$session,$owner):int {
            if ($purpose!=='login' && !hash_equals($this->ownerHash($session,$owner,$purpose==='edit'),$emailHash))
                throw new ApiError(400,'address');
            $this->cleanup();
            $now = time();
            $counts = $this->query('SELECT COUNT(*) AS total, SUM(email_hash=?) AS per_email_hash,
                SUM(source=? AND sent>?) AS per_ip, SUM(sent>?) AS hourly, MAX(CASE WHEN email_hash=? THEN sent END) AS last_sent FROM tvs_email_sends',
                $emailHash,$source,$now-3600,$now-3600,$emailHash)->fetch(PDO::FETCH_ASSOC);
            if ($counts['total'] >= $this->limit || $counts['per_email_hash'] >= 5 || $counts['per_ip'] >= 10 || $counts['hourly'] >= 20)
                throw new ApiError(429, 'limit');
            $delay = (int)$counts['last_sent'] + 60 - $now;
            if ($delay > 0) throw new ApiError(429, 'wait', $delay);
            $this->query('INSERT INTO tvs_email_sends VALUES(?,?,?,?)',$emailHash,$source,$now,'email-'.$purpose.'-v1');
            $this->query('DELETE FROM tvs_email_challenges WHERE email_hash=?',$emailHash);
            // Не принимаем коды из предыдущего формата без префикса назначения.
            $proof=$this->codeProof($id,$session,$code);
            $this->query('INSERT INTO tvs_email_challenges VALUES(?,?,?,?,5,0)',
                $id,$emailHash,$proof,$now+300);
            return $now+300;
        });
        try {
            ($this->send)($address,$code,$purpose==='delete',$purpose==='edit');
        } catch (Throwable) {
            $this->atomic(fn()=>$this->query('DELETE FROM tvs_email_challenges WHERE id=?',$id),operation:'delivery');
            throw new ApiError(503,'delivery',60);
        }
        if (!$this->query('UPDATE tvs_email_challenges SET ready=1 WHERE id=? AND expires>?',$id,time())->rowCount())
            throw new ApiError(410,'expired');
        $result=['id'=>$id,'retryAfter'=>60];
        if ($purpose==='login') $result['expiresAt']=$expires*1000;
        return $result;
    }

    private function codeProof(string $id,string $token,string $code):string {
        if ($token==='') return self::LOGIN_FORMAT.$this->digest($id,$code);
        return $this->digest(self::LOGIN_FORMAT.$id.$token,$code);
    }

    private function ownerHash(string $token,mixed $owner,bool $editing=false):string {
        $session=$this->session($token);
        if (!$session||$session['profile_id']===null) throw new ApiError(401,$editing?'expired':'profile');
        if (!is_string($owner)||$session['profile_id']!==$owner)
            throw new ApiError(409,$editing?'changed':'account');
        if ($editing) $this->requireAdult($owner);
        return $session['email_hash'];
    }

    public function requestRemoval(array $data,string $token,string $ip):array {
        if (array_diff(array_keys($data),['op','profileId','email'])) throw new ApiError(400,'fields');
        $owner=$data['profileId']??null;
        $this->ownerHash($token,$owner);
        return $this->challenge(self::codeAddress($data['email']??null),$ip,'delete',$token,$owner);
    }

    public function remove(array $data,string $token,Board $board):array {
        $owner=$data['profileId']??null;
        $id=$data['id']??null;
        $code=$data['code']??null;
        if (array_diff(array_keys($data),['op','profileId','id','code']) ||
            !is_string($id)||!preg_match('/^delete-[a-f0-9]{64}$/D',$id) ||
            !is_string($code)||!preg_match('/^[0-9]{6}$/D',$code)) throw new ApiError(400,'code');
        $error=$this->atomic(function() use ($token,$owner,$id,$code,$board) {
            $hash=$this->ownerHash($token,$owner);
            $row=$this->query('SELECT proof,tries FROM tvs_email_challenges WHERE id=? AND email_hash=?
                AND ready=1 AND expires>? AND tries>0',$id,$hash,time())->fetch(PDO::FETCH_ASSOC);
            if (!$row) throw new ApiError(410,'expired');
            if (!hash_equals($row['proof'],$this->codeProof($id,$token,$code))) {
                $this->query('UPDATE tvs_email_challenges SET tries=tries-1 WHERE id=?',$id);
                return (int)$row['tries']===1?'expired':'code';
            }
            $board->eraseOwner($owner);
            foreach (['tvs_email_sessions','tvs_email_challenges','tvs_email_users'] as $table)
                $this->query("DELETE FROM $table WHERE email_hash=?",$hash);
            return null;
        },operation:'removeProfile');
        if ($error) throw new ApiError($error==='expired'?410:400,$error);
        return ['removed'=>true];
    }

    private static function singleEmoji(mixed $emoji):bool {
        // В разных версиях PCRE два соседних значка могут считаться одним кластером.
        if (!is_string($emoji)||strlen($emoji)>128) return false;
        $part='\p{Extended_Pictographic}\x{FE0F}?[\x{1F3FB}-\x{1F3FF}]?';
        return preg_match('/^(?:[0-9#*]\x{FE0F}\x{20E3}|\p{Regional_Indicator}{2}|'.
            '\x{1F3F4}[\x{E0061}-\x{E007A}]{5}\x{E007F}|'.$part.'(?:\x{200D}'.$part.')*)$/uD',$emoji)===1;
    }

    private function details(array $data, ?string $prior = null): array {
        $name = $data['name'] ?? null;
        if (!is_string($name)) throw new ApiError(400,'name');
        $name = trim(preg_replace('/\s+/u',' ',$name));
        if ($name==='' || mb_strlen($name,'UTF-8')>40 || preg_match('/[\p{Cc}\p{Cf}]/u',$name))
            throw new ApiError(400,'name');
        $emoji = $data['emoji'] ?? '';
        if ($emoji==='') {
            $options = ['😄','🐱','🦊','🐙','🐼','🌻','🍊','🎧','⚽','🦋'];
            $emoji = $prior ?? $options[random_int(0,count($options)-1)];
        } elseif (!self::singleEmoji($emoji)) {
            throw new ApiError(400,'emoji');
        }
        return [$name,$emoji];
    }

    private static function validSchool(mixed $school):bool {
        return $school!=='all'&&in_array($school,self::COMMUNITIES,true);
    }

    private function saveSchool(string $id,array $data):void {
        $school=$data['school']??null;
        if (!self::validSchool($school)) throw new ApiError(400,'school');
        // До первого подтверждённого выбора старый профиль остаётся без учебного заведения.
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_profile_schools (
            user_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            school TEXT NOT NULL
        )');
        $this->query('INSERT INTO tvs_profile_schools(user_id,school) VALUES(?,?)
            ON CONFLICT(user_id) DO UPDATE SET school=excluded.school',$id,$school);
    }

    private function user(string $emailHash): ?array {
        $user=$this->query('SELECT id,name,emoji FROM tvs_email_users WHERE email_hash=?',$emailHash)->fetch(PDO::FETCH_ASSOC);
        if (!$user) return null;
        $age=$this->ageState($user['id']);
        if ($age!=='confirmed') $user['ageStatus']=$age;
        $user['school']=null;
        if ($this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_schools'")->fetchColumn()) {
            $school=$this->query('SELECT school FROM tvs_profile_schools WHERE user_id=?',$user['id'])->fetchColumn();
            if (self::validSchool($school)) $user['school']=$school;
        }
        if ($this->operator!==''&&hash_equals($this->digest('email',$this->operator),$emailHash)) $user['moderator']=true;
        return $user+$this->appearance($user['id']);
    }

    private function create(string $emailHash,array $data): array {
        if (($data['agreement'] ?? null)!==$this->agreementVersion() || ($data['privacy'] ?? null)!==$this->privacyVersion())
            throw new ApiError(422,'consent');
        [$name,$emoji] = $this->details($data);
        $id=bin2hex(random_bytes(32));
        // Оба пути регистрации вызывают create внутри общей транзакции.
        // Расширение не меняет схему старых записей и совместимо с откатом PHP.
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_registration_consents (
            user_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            agreement_version TEXT NOT NULL, privacy_version TEXT NOT NULL, accepted_at INTEGER NOT NULL
        )');
        // Пока профиля нет, у адреса могут быть только незавершённые входы.
        // При создании ни один их старый идентификатор не должен стать сессией профиля.
        $this->query('DELETE FROM tvs_email_sessions WHERE email_hash=?',$emailHash);
        $this->query('DELETE FROM tvs_email_challenges WHERE email_hash=?',$emailHash);
        $this->query('INSERT INTO tvs_email_users VALUES(?,?,?,?)',$emailHash,$id,$name,$emoji);
        $this->saveSchool($id,$data);
        $this->query('INSERT INTO tvs_registration_consents (user_id,agreement_version,privacy_version,accepted_at)
            VALUES(?,?,?,?)',$id,$this->agreementVersion(),$this->privacyVersion(),time());
        $this->recordAge($id,$data);
        $this->saveAppearance($id,$data);
        $this->savePortrait($id,$data);
        return $this->user($emailHash);
    }

    public function verify(array $data,string $previous): array {
        $id = $data['id'] ?? null;
        $code = $data['code'] ?? null;
        $editing=array_key_exists('editProfileId',$data);
        $idPattern=$editing?'/^edit-[a-f0-9]{64}$/D':'/^[a-f0-9]{64}$/D';
        if (!is_string($id) || !preg_match($idPattern,$id) ||
            !is_string($code) || !preg_match('/^[0-9]{6}$/D',$code)) throw new ApiError(400,'code');
        // В новом сценарии код не создаёт профиль. Прежний клиент ещё может
        // отправить имя с подтверждениями одним запросом без rememberEmail.
        $remember=array_key_exists('rememberEmail',$data);
        if ($remember) {
            if (array_diff(array_keys($data),['id','code','rememberEmail'])) throw new ApiError(400,'format');
        } else {
            $fields=['id','code','name','emoji','school','avatarColor','statusEmoji'];
            if ($editing) array_push($fields,'portrait','portraitStamp','portraitPolicy');
            if (array_diff(array_keys($data),$fields,$editing?['editProfileId']:['agreement','privacy','adult'])) throw new ApiError(400,'format');
        }
        if (!$editing && ($data['name'] ?? '')!=='') $this->details($data);
        $result = $this->atomic(function () use ($id,$code,$data,$previous,$editing,$remember) {
            $owner=$editing?$this->ownerHash($previous,$data['editProfileId'],true):null;
            $row = $this->query('SELECT email_hash,proof,tries,expires FROM tvs_email_challenges
                WHERE id=? AND ready=1 AND expires>? AND tries>0',$id,time())->fetch(PDO::FETCH_ASSOC);
            if (!$row || (int)$row['expires']<=time() ||
                ($editing ? !hash_equals($owner,$row['email_hash']) : !str_starts_with($row['proof'],self::LOGIN_FORMAT)))
                throw new ApiError(410,'expired');
            // Подтверждение правки действует только в том же сеансе того же профиля.
            $proof=$this->codeProof($id,$editing?$previous:'',$code);
            if (!hash_equals($row['proof'],$proof)) {
                $this->query('UPDATE tvs_email_challenges SET tries=tries-1 WHERE id=?',$id);
                // Сначала фиксируем использованную попытку, затем возвращаем ошибку.
                return (int)$row['tries']===1 ? 'expired' : 'code';
            }
            $address=$remember?self::address($data['rememberEmail']):null;
            if ($remember&&!hash_equals($row['email_hash'],$this->digest('email',$address))) throw new ApiError(400,'address');
            $this->query('DELETE FROM tvs_email_challenges WHERE id=?',$id);
            $user = $this->user($row['email_hash']);
            if ($editing) return $this->updateProfile($previous,$row['email_hash'],$user,$data);
            $created = !$user && ($data['name'] ?? '')!=='';
            if ($created) $user = $this->create($row['email_hash'],$data);
            $this->endSession($previous);
            return $this->issueSession($row['email_hash'],$user,$created,$address);
        });
        if (is_string($result)) throw new ApiError($result==='expired' ? 410 : 400,$result);
        return $result;
    }

    private function issueSession(string $hash,?array $user,bool $created,?string $address=null):array {
        $token=bin2hex(random_bytes(32));
        $expires=time()+($user?604800:300);
        $scope=$user?'session':'pending:'.self::LOGIN_FORMAT;
        $this->query('INSERT INTO tvs_email_sessions VALUES(?,?,?)',$this->digest($scope,$token),$hash,$expires);
        if ($user) $user+=$this->portrait($user['id'],true);
        $result=['token'=>$token,'user'=>$user,'expires'=>$expires*1000,'created'=>$created];
        if (!$user&&$address!==null) $result['pendingId']=$this->pendingId($token);
        if ($address!==null&&function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt'))
            $result['ownerCookie']=OwnerEmailCookie::seal($address,$token,$expires,$this->pepper);
        return $this->withContacts($result);
    }

    // Различает вкладки с разными началами регистрации. Сам по себе
    // маркер не позволяет восстановить сеанс или определить почту.
    private function pendingId(string $token):string {
        return substr($this->digest('pending-id-v1',$token),0,32);
    }

    private function session(string $token): ?array {
        if (!preg_match('/^[a-f0-9]{64}$/D',$token)) return null;
        // Короткий токен не становится входом, даже если профиль появился уже
        // после выдачи токена. Тип сессии и владелец проверяются одним запросом.
        return $this->query('SELECT s.email_hash,s.expires,u.id AS profile_id FROM tvs_email_sessions s
            LEFT JOIN tvs_email_users u ON u.email_hash=s.email_hash WHERE s.expires>? AND
            ((s.digest=? AND u.id IS NULL) OR (s.digest=? AND u.id IS NOT NULL))',
            time(),$this->digest('pending:'.self::LOGIN_FORMAT,$token),$this->digest('session',$token))->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    private function sessionResult(?array $row,bool $withPhoto):array {
        if (!$row) return ['user'=>null];
        if ($row['profile_id']===null) return ['user'=>null,'expires'=>$row['expires']*1000];
        $user=$this->user($row['email_hash']);
        if (($user['id']??null)!==$row['profile_id']) return ['user'=>null];
        if ($withPhoto) $user+=$this->portrait($user['id'],true);
        return ['user'=>$user,'expires'=>$row['expires']*1000];
    }

    public function current(string $token,bool $withPhoto=true): array {
        return $this->sessionResult($this->session($token),$withPhoto);
    }

    // Только приватный /session. Не добавляем адрес в user: этот объект
    // используется также для определения прав, авторов и участников встреч.
    public function ownerSession(string $token,array $data,mixed $cookie):array {
        $row=$this->session($token);
        $result=$this->sessionResult($row,true);
        if ($data===['checkBoard'=>true]) return $result;
        $result=$this->withContacts($result);
        $remember=array_key_exists('rememberEmail',$data);
        if (!$result['user']) {
            if ($remember) throw new ApiError(401,'profile');
            if ($row!==null&&$row['profile_id']===null) $result['pendingId']=$this->pendingId($token);
            return $result;
        }
        if ($remember) {
            if (($data['profileId']??null)!==$result['user']['id']) throw new ApiError(409,'changed');
            $address=self::address($data['rememberEmail']);
        } elseif (!empty($result['user']['moderator'])) {
            // Оператор уже подтверждён по версии документов, закреплённой
            // почте и контрольному значению текущего профиля.
            $address=$this->operator;
        } else {
            $address=OwnerEmailCookie::read($cookie,$token,(int)$row['expires'],$this->pepper);
        }
        if ($address!==null&&hash_equals($row['email_hash'],$this->digest('email',$address))) {
            $result['ownerEmail']=$address;
        } elseif ($remember) {
            throw new ApiError(400,'address');
        }
        return $result;
    }

    public function profile(string $token,array $data,mixed $ownerCookie=null): array {
        if (array_diff(array_keys($data),['id','pendingId','name','emoji','school','adult','agreement','privacy','avatarColor','statusEmoji','portrait','portraitStamp','portraitPolicy'])) throw new ApiError(400,'format');
        return $this->atomic(function () use ($token,$data,$ownerCookie) {
            $row = $this->session($token);
            if (!$row) throw new ApiError(401,'expired');
            if (array_key_exists('pendingId',$data)&&($row['profile_id']!==null||
                !is_string($data['pendingId'])||!hash_equals($this->pendingId($token),$data['pendingId']))) throw new ApiError(409,'changed');
            $user = $this->user($row['email_hash']);
            if (($user['id'] ?? null) !== ($data['id'] ?? null)) throw new ApiError(409,'changed');
            // /profile завершает только регистрацию. Правки принимает verify с одноразовым кодом.
            if ($user) throw new ApiError(403,'verificationRequired');
            $address=OwnerEmailCookie::read($ownerCookie,$token,(int)$row['expires'],$this->pepper);
            if ($address!==null&&!hash_equals($row['email_hash'],$this->digest('email',$address))) $address=null;
            $created=$this->create($row['email_hash'],$data);
            return $this->issueSession($row['email_hash'],$created,true,$address);
        });
    }

    // Всегда внутри транзакции. Ошибка оформления откатывает и подтверждение кода.
    private function updateProfile(string $token,string $hash,array $user,array $data):array {
        [$name,$emoji]=$this->details($data,$user['emoji']);
        $this->saveSchool($user['id'],$data);
        $this->saveAppearance($user['id'],$data);
        $this->savePortrait($user['id'],$data);
        $this->query('UPDATE tvs_email_users SET name=?, emoji=? WHERE email_hash=?',$name,$emoji,$hash);
        $updated=$this->current($token);
        // Сравниваем сохранённые значения, включая нормализацию статуса старых клиентов.
        // Смена только ленты ничего не отзывает. Возврат прежних полей не возобновляет показ.
        foreach (['name','emoji','avatarColor','statusEmoji'] as $field) {
            if (($user[$field]??'')===($updated['user'][$field]??'')) continue;
            if ($this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_board_signatures'")->fetchColumn())
                $this->query('DELETE FROM tvs_board_signatures WHERE meeting_id IN
                    (SELECT id FROM tvs_board_meetings WHERE owner_id=?)',$user['id']);
            break;
        }
        return $this->withContacts($updated);
    }

    public function logoutOthers(string $token,array $data):array {
        if (array_diff(array_keys($data),['op','profileId'])) throw new ApiError(400,'fields');
        return $this->atomic(function() use ($token,$data) {
            $hash=$this->ownerHash($token,$data['profileId']??null);
            $this->query('DELETE FROM tvs_email_sessions WHERE email_hash=? AND digest<>?',
                $hash,$this->digest('session',$token));
            $this->query('DELETE FROM tvs_email_challenges WHERE email_hash=?',$hash);
            return ['revoked'=>true];
        });
    }

    public function logout(string $token): array {
        if ($token!=='') $this->atomic(fn()=>$this->endSession($token),operation:'logout');
        return ['user'=>null];
    }

    private function endSession(string $token):void {
        if ($token!=='') $this->query('DELETE FROM tvs_email_sessions WHERE digest IN (?,?)',
            $this->digest('session',$token),$this->digest('pending:'.self::LOGIN_FORMAT,$token));
    }
}
