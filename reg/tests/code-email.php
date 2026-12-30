<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli'||function_exists('mail')||function_exists('proc_open')) throw new RuntimeException('Отключите отправку и запуск процессов');
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
$address=mailbox('code-check');
$messages=[];
// Подмена возможна только в CLI с явно отключённой mail().
if (!function_exists('mail')) {
    function mail(string $to,string $subject,string $body,array $headers):bool {
        global $messages;
        $messages[]=compact('to','subject','body','headers');
        return true;
    }
}
function checkLetter(bool $ok):void {
    if (!$ok) throw new RuntimeException('Не прошла проверка письма на строке '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function parts(string $contentType,string $body):array {
    checkLetter(preg_match('/boundary="([^"]+)"/',$contentType,$matches)===1);
    $parts=explode('--'.$matches[1],$body);
    checkLetter(array_shift($parts)===''&&array_pop($parts)==="--\r\n");
    return array_map(static function($part) {
        [$headers,$body]=explode("\r\n\r\n",trim($part),2);
        return [$headers,$body."\r\n"];
    },$parts);
}
function decoded(array $part,string $type):string {
    [$headers,$data]=$part;
    checkLetter(str_contains($headers,'Content-Type: '.$type)&&str_contains($headers,'Content-Transfer-Encoding: base64'));
    checkLetter(max(array_map('strlen',explode("\r\n",$data)))<=76);
    $bytes=base64_decode($data,true);
    checkLetter(is_string($bytes)&&$bytes!=='');
    return $bytes;
}
$code='001287';
$images=[];
foreach (['Код для входа','Изменение профиля','Удаление профиля'] as $i=>$title) {
    deliver('mail',$address,$code,$i===2,$i===1);
    checkLetter(count($messages)===$i+1);
    ['to'=>$to,'subject'=>$subject,'body'=>$body,'headers'=>$headers]=$messages[$i];
    checkLetter($to===$address&&$subject==='=?UTF-8?B?'.base64_encode($title).'?=');
    checkLetter(str_ends_with($headers['From'],'<'.SENDER.'>')&&$headers['Auto-Submitted']==='auto-generated');
    checkLetter(str_starts_with($headers['Content-Type'],'multipart/alternative;')&&!isset($headers['Content-Transfer-Encoding']));
    checkLetter(!preg_match('/(?<!\r)\n|\r(?!\n)/',$body));
    $alternatives=parts($headers['Content-Type'],$body);
    checkLetter(count($alternatives)===2&&str_contains($alternatives[1][0],'multipart/related'));
    $plain=decoded($alternatives[0],'text/plain; charset=UTF-8');
    $related=parts(...$alternatives[1]);
    checkLetter(count($related)===3);
    $html=decoded($related[0],'text/html; charset=UTF-8');
    foreach ([$plain,$html] as $copy) {
        $copy=str_replace('&nbsp;',' ',$copy);
        foreach ([$title,'5 минут','Никому'] as $word) checkLetter(str_contains($copy,$word));
        checkLetter(!str_contains($copy,$to)&&!str_contains($copy,'{{')&&!str_contains($copy,'__MAIL_'));
        checkLetter(str_contains($copy,'навсегда')===($i===2));
    }
    checkLetter(str_contains($plain,"\r\n$code\r\n")&&str_contains($html,">$code</td>"));
    checkLetter(!str_contains(explode('</div>',$html,2)[0],$code));
    checkLetter(!preg_match('~(https?://|<script|<form|<iframe|url\\s*\\()~i',$html));
    checkLetter(str_contains($html,'prefers-color-scheme:dark')&&str_contains($html,'#f5f5f5')&&str_contains($html,'#0a0a0a'));
    checkLetter(substr_count($html,'src="cid:')===2);
    foreach (array_slice($related,1) as $part) {
        checkLetter(str_contains($part[0],'Content-Disposition: inline')&&preg_match('/Content-ID: <([^>]+)>/',$part[0],$m)===1);
        checkLetter(str_contains($html,'src="cid:'.$m[1].'"'));
        $png=decoded($part,'image/png');
        checkLetter(str_starts_with($png,"\x89PNG\r\n\x1a\n"));
    }
    $images[]=hash('sha256',$png);
}
checkLetter(count(array_unique($images))===3);
foreach (['12345','1234567',"123456\n",'12<345','+12345'] as $bad) {
    try {deliver('mail',$address,$bad);} catch (RuntimeException) {continue;}
    throw new RuntimeException('Принят неверный код');
}
checkLetter(count($messages)===3);
echo "Три письма с кодом, текст, HTML, встроенные картинки, ведущие нули и отказ до отправки проверены без сети\n";
