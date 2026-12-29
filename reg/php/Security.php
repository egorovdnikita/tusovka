<?php
declare(strict_types=1);

function validateRequest(array $server):string {
    if (($server['HTTPS']??'')!=='on'||($server['HTTP_HOST']??'')!=='__REG_HOST__'||
        ($server['HTTP_ORIGIN']??'')!=='https://__REG_HOST__'||
        ($server['HTTP_SEC_FETCH_SITE']??'same-origin')!=='same-origin') throw new ApiError(403,'origin');
    if (($server['REQUEST_METHOD']??'')!=='POST') throw new ApiError(405,'method');
    $route=$server['REQUEST_URI']??'';
    if (!in_array($route,['/board.php','/auth-api/start','/auth-api/verify','/auth-api/session','/auth-api/profile','/auth-api/logout'],true))
        throw new ApiError(404,'missing');
    if (!preg_match('~^application/json(?:\s*;\s*charset=utf-8)?$~iD',$server['CONTENT_TYPE']??''))
        throw new ApiError(415,'format');
    return $route;
}

function requestLimit(string $route):int {
    return match ($route) {
        '/auth-api/verify','/auth-api/profile'=>185000,
        '/board.php'=>310000,
        default=>2048
    };
}

function parseRequest(string $route,string $raw):array {
    if (strlen($raw)>requestLimit($route)) throw new ApiError(413,'format');
    $data=json_decode($raw,true,4);
    if (!is_array($data)||!str_starts_with(ltrim($raw),'{')) throw new ApiError(400,'format');
    if (strlen($raw)>2048&&($route==='/board.php'?($data['op']??null)!=='save':
        (($data['syncPhoto']??null)!==true||!is_string($data['profilePhoto']??null)||strlen($raw)-strlen($data['profilePhoto'])>2048))) throw new ApiError(413,'format');
    foreach ($data as $key=>$value) {
        if (!is_string($key)||is_array($value)) throw new ApiError(400,'format');
    }
    if (($route==='/auth-api/logout'&&$data!==[])||
        ($route==='/auth-api/session'&&$data!==[]&&$data!==['checkBoard'=>true])||
        ($route==='/board.php'&&!is_string($data['op']??null))) throw new ApiError(400,'format');
    return $data;
}

trait RequestLimits {
    // Отдельная транзакция учитывает и неуспешные попытки. Чтение ленты и фото не пишет в БД.
    public function limitRequests(string $route,array $data,string $token,string $ip):void {
        $action=$route==='/board.php'?($data['op']??null):$route;
        if ($route==='/board.php'&&(!is_string($action)||str_starts_with($action,'/'))) throw new ApiError(400,'fields');
        $max=match ($action) {
            '/auth-api/start'=>12, '/auth-api/verify'=>25,
            '/auth-api/profile'=>12, 'requestRemoval'=>6, 'removeProfile'=>12,
            'interest'=>60, 'report'=>12, 'restoreHidden'=>30, 'export'=>5, 'logoutOthers'=>5,
            'queue'=>60, 'decide'=>30,
            default=>0
        };
        if (!$max) return;
        if ($action==='/auth-api/start'||$action==='/auth-api/verify') {
            $source=inet_pton($ip);
            if (!$source) throw new ApiError(503,'unavailable');
        } else {
            $source=$this->session($token)['email_hash']??null;
            if (!$source) throw new ApiError(401,'profile');
        }
        $key=$this->digest('rate:'.$action,$source);
        $this->atomic(function()use($key,$max){
            $now=time();
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_request_limits (
                bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
            ); CREATE INDEX IF NOT EXISTS request_expiry ON tvs_request_limits(expires)');
            $this->query('DELETE FROM tvs_request_limits WHERE expires<=?',$now);
            $row=$this->query('SELECT hits,expires FROM tvs_request_limits WHERE bucket=?',$key)->fetch(PDO::FETCH_ASSOC);
            if ($row&&$row['hits']>=$max) throw new ApiError(429,'slowDown',max(1,$row['expires']-$now));
            $this->query('INSERT INTO tvs_request_limits VALUES(?,1,?)
                ON CONFLICT(bucket) DO UPDATE SET hits=hits+1',$key,$now+60);
        });
    }
}
