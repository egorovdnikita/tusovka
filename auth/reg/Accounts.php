<?php
declare(strict_types=1);

final class ApiError extends RuntimeException {
    public function __construct(int $status, string $reason, public int $retryAfter = 0) {
        parent::__construct($reason, $status);
    }
}

final class Accounts {
    public function __construct(
        private PDO $db, private string $pepper, private int $limit, private Closure $send
    ) {
        if (strlen($pepper) < 32 || $limit < 1) throw new RuntimeException();
    }

    private function digest(string $key, string $value): string {
        return hash_hmac('sha256', $key.chr(0).$value, $this->pepper);
    }

    private function query(string $sql, ...$args): PDOStatement {
        $q = $this->db->prepare($sql);
        $q->execute($args);
        return $q;
    }

    // Транзакции короткие. Сетевой запрос выполняется после фиксации лимитов.
    private function atomic(Closure $action): mixed {
        $this->db->beginTransaction();
        try {
            $result = $action();
            $this->db->commit();
            return $result;
        } catch (Throwable $e) {
            if ($this->db->inTransaction()) $this->db->rollBack();
            throw $e;
        }
    }

    public function cleanup(): void {
        $now = time();
        $this->query('DELETE FROM tv_sends WHERE sent <= ?', $now-86400);
        foreach (['tv_sessions','tv_permits','tv_challenges'] as $table)
            $this->query("DELETE FROM $table WHERE expires <= ?", $now);
    }

    public function start(array $data, string $ip): array {
        $number = $data['phone'] ?? null;
        if (!is_string($number) || !preg_match('/^\+79[0-9]{9}$/D', $number) ||
            ($data['consent'] ?? false) !== true) throw new ApiError(400, 'phone');
        $addr = inet_pton($ip);
        if (!$addr) throw new ApiError(503, 'unavailable');
        $phone = $this->digest('phone', $number);
        $source = $this->digest('ip', $addr);
        $id = bin2hex(random_bytes(32));
        $code = sprintf('%06d', random_int(0, 999999));
        $this->atomic(function () use ($id,$code,$phone,$source) {
            if (!$this->query('SELECT id FROM tv_guard WHERE id=1 FOR UPDATE')->fetchColumn())
                throw new ApiError(503, 'unavailable');
            $this->cleanup();
            $now = time();
            $counts = $this->query('SELECT COUNT(*) AS total, SUM(phone=?) AS per_phone,
                SUM(source=? AND sent>?) AS per_ip, MAX(IF(phone=?,sent,NULL)) AS last_sent FROM tv_sends',
                $phone,$source,$now-3600,$phone)->fetch(PDO::FETCH_ASSOC);
            if ($counts['total'] >= $this->limit || $counts['per_phone'] >= 5 || $counts['per_ip'] >= 10)
                throw new ApiError(429, 'limit');
            $delay = (int)$counts['last_sent'] + 48 - $now;
            if ($delay > 0) throw new ApiError(429, 'wait', $delay);
            $this->query('INSERT INTO tv_sends VALUES(?,?,?,?)',$phone,$source,$now,'sms-service-v1');
            $this->query('DELETE FROM tv_challenges WHERE phone=?',$phone);
            $this->query('INSERT INTO tv_challenges VALUES(?,?,?,?,5,0)',
                $id,$phone,$this->digest($id,$code),$now+300);
        });
        try {
            ($this->send)($number,$code);
        } catch (Throwable) {
            $this->query('DELETE FROM tv_challenges WHERE id=?',$id);
            throw new ApiError(503,'delivery');
        }
        if (!$this->query('UPDATE tv_challenges SET ready=1 WHERE id=? AND expires>?',$id,time())->rowCount())
            throw new ApiError(410,'expired');
        return ['id'=>$id,'retryAfter'=>48];
    }

    private function details(array $data, ?string $prior = null): array {
        $name = $data['name'] ?? null;
        if (!is_string($name)) throw new ApiError(400,'name');
        $name = trim(preg_replace('/\s+/u',' ',$name));
        if ($name==='' || mb_strlen($name,'UTF-8')>40 || preg_match('/[\p{Cc}\p{Cf}]/u',$name))
            throw new ApiError(400,'name');
        $emoji = $data['emoji'] ?? '';
        if (!is_string($emoji) || strlen($emoji)>128 || !preg_match('/^\X$/uD',$emoji) ||
            !preg_match('/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u',$emoji)) {
            $options = ['😄','🐱','🦊','🐙','🐼','🌻','🍊','🎧','⚽','🦋'];
            $emoji = $prior ?? $options[random_int(0,count($options)-1)];
        }
        return [$name,$emoji];
    }

    private function user(string $phone): ?array {
        return $this->query('SELECT id,name,emoji FROM tv_users WHERE phone=?',$phone)->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    private function create(string $phone,array $data): array {
        [$name,$emoji] = $this->details($data);
        $this->query('INSERT INTO tv_users VALUES(?,?,?,?)',$phone,bin2hex(random_bytes(32)),$name,$emoji);
        return $this->user($phone);
    }

    public function verify(array $data,string $previous): array {
        $id = $data['id'] ?? null;
        $code = $data['code'] ?? null;
        if (!is_string($id) || !preg_match('/^[a-f0-9]{64}$/D',$id) ||
            !is_string($code) || !preg_match('/^[0-9]{6}$/D',$code)) throw new ApiError(400,'code');
        $result = $this->atomic(function () use ($id,$code,$data,$previous) {
            $row = $this->query('SELECT phone,proof,tries FROM tv_challenges
                WHERE id=? AND ready=1 AND expires>? AND tries>0 FOR UPDATE',$id,time())->fetch(PDO::FETCH_ASSOC);
            if (!$row) throw new ApiError(410,'expired');
            if (!hash_equals($row['proof'],$this->digest($id,$code))) {
                $this->query('UPDATE tv_challenges SET tries=tries-1 WHERE id=?',$id);
                // Сначала фиксируем использованную попытку, затем возвращаем ошибку.
                return (int)$row['tries']===1 ? 'expired' : 'code';
            }
            $this->query('DELETE FROM tv_challenges WHERE id=?',$id);
            $user = $this->user($row['phone']);
            $created = !$user && ($data['name'] ?? '')!=='';
            if ($created) $user = $this->create($row['phone'],$data);
            $token = bin2hex(random_bytes(32));
            $expires = time()+($user ? 604800 : 300);
            $this->logout($previous);
            $this->query('INSERT INTO tv_sessions VALUES(?,?,?)',$this->digest('session',$token),$row['phone'],$expires);
            return ['token'=>$token,'user'=>$user,'expires'=>$expires*1000,'created'=>$created];
        });
        if (is_string($result)) throw new ApiError($result==='expired' ? 410 : 400,$result);
        return $result;
    }

    private function session(string $token,bool $lock=false): ?array {
        if (!preg_match('/^[a-f0-9]{64}$/D',$token)) return null;
        return $this->query('SELECT phone,expires FROM tv_sessions WHERE digest=? AND expires>?'.($lock?' FOR UPDATE':''),
            $this->digest('session',$token),time())->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    public function current(string $token): array {
        $row = $this->session($token);
        return $row ? ['user'=>$this->user($row['phone']),'expires'=>$row['expires']*1000] : ['user'=>null];
    }

    public function profile(string $token,array $data): array {
        return $this->atomic(function () use ($token,$data) {
            $row = $this->session($token,true);
            if (!$row) throw new ApiError(401,'expired');
            $user = $this->user($row['phone']);
            if (($user['id'] ?? null) !== ($data['id'] ?? null)) throw new ApiError(409,'changed');
            if ($user) {
                [$name,$emoji] = $this->details($data,$user['emoji']);
                $this->query('UPDATE tv_users SET name=?, emoji=? WHERE phone=?',$name,$emoji,$row['phone']);
            } else {
                $this->create($row['phone'],$data);
                $this->query('UPDATE tv_sessions SET expires=? WHERE digest=?',time()+604800,$this->digest('session',$token));
            }
            return $this->current($token);
        });
    }

    public function logout(string $token): array {
        if ($token!=='') $this->query('DELETE FROM tv_sessions WHERE digest=?',$this->digest('session',$token));
        return ['user'=>null];
    }

    public function permit(string $token,array $data): array {
        $user = $this->current($token)['user'];
        if (!$user || $user['id']!==($data['id'] ?? null)) throw new ApiError(403,'changed');
        $draft = $data['draft'] ?? '';
        if (!is_string($draft) || !preg_match('/^[a-f0-9-]{36}$/D',$draft)) throw new ApiError(400,'format');
        $ticket = bin2hex(random_bytes(32));
        $this->query('REPLACE INTO tv_permits VALUES(?,?,?,?)',
            $this->digest('ticket',$ticket),$this->digest('session',$token),$draft,time()+60);
        return ['ticket'=>$ticket];
    }

    public function redeem(string $ticket): array {
        if (!preg_match('/^[a-f0-9]{64}$/D',$ticket)) throw new ApiError(403,'expired');
        return $this->atomic(function () use ($ticket) {
            $hash = $this->digest('ticket',$ticket);
            $row = $this->query('SELECT u.name,u.emoji,u.id,p.draft FROM tv_permits p
                JOIN tv_sessions s ON p.digest=s.digest JOIN tv_users u ON s.phone=u.phone
                WHERE p.ticket=? AND p.expires>? AND s.expires>? FOR UPDATE',$hash,time(),time())->fetch(PDO::FETCH_ASSOC);
            if (!$row) throw new ApiError(403,'expired');
            $this->query('DELETE FROM tv_permits WHERE ticket=?',$hash);
            $h = $this->digest('meeting',$row['id'].':'.$row['draft']);
            $id = substr($h,0,8).'-'.substr($h,8,4).'-4'.substr($h,13,3).'-8'.substr($h,17,3).'-'.substr($h,20,12);
            return ['id'=>$id,'name'=>$row['name'],'emoji'=>$row['emoji']];
        });
    }
}
