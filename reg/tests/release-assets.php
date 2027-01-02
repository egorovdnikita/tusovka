<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
function ensure(bool $ok):void { if (!$ok) throw new RuntimeException('Ошибка установки'); }
$root=getenv('TEST_PATH');
ensure(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($root),'tusovka-live.'));
$web=$root.'/public';
$base=$root.'/private';
ensure(mkdir($web,0700)&&mkdir($base,0700));
$pin=hash('sha256','owner@example.com');
$sub=['__NAME__'=>'Тестовый Автор','__EMAIL__'=>'owner@example.com','__INN__'=>str_repeat('0',12)];
$old=strtr(file_get_contents(__DIR__.'/../../.data/reg/requisites-v35.html'),$sub);
$expected=strtr(file_get_contents(__DIR__.'/../../.data/reg/requisites-contacts.html'),$sub);
ensure(Accounts::documentsMatch($old,true,true)&&!Accounts::documentsMatch($old,true));
ensure(Accounts::documentsMatch($expected,true)&&!Accounts::documentsMatch($expected,true,true));
$v34=strtr(file_get_contents(__DIR__.'/../../.data/reg/requisites-v34.html'),$sub);
ensure(!Accounts::documentsMatch($v34,true)&&!Accounts::documentsMatch($v34,true,true));
$v26=strtr(file_get_contents(__DIR__.'/../../.data/reg/requisites-v26.html'),$sub);
ensure(!Accounts::documentsMatch($v26,true)&&!Accounts::documentsMatch($v26,true,true));
$v9=strtr(file_get_contents(__DIR__.'/../../.data/reg/requisites-v9.html'),$sub);
ensure(!Accounts::documentsMatch($v9,true)&&!Accounts::documentsMatch($v9,true,true));
$mixed=preg_replace('~<section id="contacts">.*?</section>~s',
    preg_match('~<section id="contacts">.*?</section>~s',$v9,$matches)?$matches[0]:'',$expected);
ensure(!Accounts::documentsMatch($mixed,true)&&!Accounts::documentsMatch($mixed,true,true));
$docs=$web.'/requisites.html';
function refuse(Closure $fn):void {
    try {$fn();} catch(RuntimeException $e) {return;}
    throw new RuntimeException('Нет защитного отказа');
}
$run=fn()=>ReleaseAssets::install($web,$base,$pin);
file_put_contents($base.'/requisites-v9.html',$v9);
file_put_contents($base.'/requisites-v34.html',$v34);
file_put_contents($base.'/requisites-v26.html',$v26);
file_put_contents($docs,$old.'<!-- extra -->');
refuse($run);
ensure(!is_file($web.'/app-sw.js'));
file_put_contents($docs,$old);
chmod($docs,0644);
refuse(fn()=>ReleaseAssets::install($web,$base,str_repeat('0',64)));
file_put_contents($web.'/icon-192.png','other');
refuse($run);
ensure(file_get_contents($docs)===$old&&file_get_contents($web.'/icon-192.png')==='other');
unlink($web.'/icon-192.png');
$upgrade=fn()=>ReleaseAssets::install($web,$base,$pin,true);
file_put_contents($docs,$old.'<!-- local change -->');
refuse($upgrade);
file_put_contents($docs,$old);
$upgrade();
$upgrade();
ensure(!is_file($web.'/app-sw.js'));
$run();
$run();
ensure(file_get_contents($docs)===$expected&&(fileperms($docs)&0777)===0644);
ensure(file_get_contents($base.'/requisites-v35.html')===$old&&(fileperms($base.'/requisites-v35.html')&0777)===0600);
ensure(file_get_contents($base.'/requisites-v9.html')===$v9);
ensure(file_get_contents($base.'/requisites-v26.html')===$v26);
foreach(glob(__DIR__.'/../pwa/*') as $source) {
    $content=str_replace('__FAVICON_SVG__',base64_encode(file_get_contents($web.'/favicon.svg')),file_get_contents($source));
    ensure(file_get_contents($web.'/'.basename($source))===$content);
}
[$width,$height,$type]=getimagesize($web.'/social-v1.jpg');
ensure($width===900&&$height===600&&$type===IMAGETYPE_JPEG);
// Установка № 35 со старым меню. Правки владельца автоматически не заменяются.
$prior=strtr(file_get_contents(__DIR__.'/../../.data/reg/requisites-v35-before-support.html'),$sub);
ensure(Accounts::documentsMatch($prior,true,true)&&!str_contains($prior,'href="#age"'));
file_put_contents($docs,$prior.'<!-- local change -->');
refuse($upgrade);
ensure(file_get_contents($docs)===$prior.'<!-- local change -->');
file_put_contents($docs,$prior);
$upgrade();
$upgrade();
ensure(file_get_contents($docs)===$expected&&str_contains($expected,'href="#age"'));
ensure(file_get_contents($base.'/requisites-v35-before-support.html')===$prior);
// Старая установка может ещё ждать и значков, и обновления меню.
$legacy=preg_replace('~<link rel="icon" href="/favicon[.]ico[^>]+>.*?<link rel="apple-touch-icon"[^>]+>~s',
    '<link rel="icon" href="data:,">',$prior,1,$count);
ensure($count===1);
file_put_contents($docs,$legacy);
$run();
ensure(file_get_contents($docs)===$expected);
ensure(file_get_contents($base.'/requisites-v35-before-support-and-icons.html')===$legacy);
$previous=preg_replace('~<link rel="icon" href="/favicon[.]ico[^>]+>.*?<link rel="apple-touch-icon"[^>]+>~s',
    '<link rel="icon" href="data:,">',$old,1,$replacements);
ensure($replacements===1&&Accounts::documentsMatch($previous,true,true));
file_put_contents($docs,$previous.'<!-- extra -->');
refuse($run);
ensure(file_get_contents($docs)===$previous.'<!-- extra -->');
file_put_contents($docs,$previous);
$run();
$run();
ensure(file_get_contents($docs)===$expected&&file_get_contents($base.'/requisites-v35-before-icons.html')===$previous);
ensure((fileperms($base.'/requisites-v35-before-icons.html')&0777)===0600);
ensure(file_get_contents($base.'/requisites-v35.html')===$old);
ensure(file_get_contents($base.'/requisites-v34.html')===$v34);
file_put_contents($web.'/favicon.svg','other');
refuse($run);
ensure(file_get_contents($web.'/favicon.svg')==='other');
file_put_contents($web.'/favicon.svg',file_get_contents(__DIR__.'/../pwa/favicon.svg'));
ensure(!is_file($base.'/push.pem')&&!is_file($base.'/push.enabled'));
unlink($web.'/app-sw.js');
symlink($docs,$web.'/app-sw.js');
refuse($run);
ensure(file_get_contents($docs)===$expected);
echo "Установка приложения и документов, защита изменений, повтор без перезаписи — OK\n";
