<?php
declare(strict_types=1);

// Дополнительные файлы уже находятся в проверенном выпуске. Доступ только из CLI.
// Команда не принимает путей, адресов или содержимого из пользовательских запросов.
final class ReleaseAssets {
    private const APP=['favicon.ico','favicon.svg','apple-touch-icon.png','icon-192.png','icon-512.png','social-v1.jpg','manifest.webmanifest','app-sw.js'];
    private const BUNDLE='__PWA_PACK__';
    private const ICON_LINKS='__APP_ICONS__';
    private const BEFORE_ICONS='__BEFORE_ICONS__';
    private const LEGACY_ICONS='__LEGACY_ICONS__';
    private const BEFORE_SUPPORT='__BEFORE_SUPPORT__';
    private const SOURCE='__DOCUMENT_SOURCE__';
    private const PAGE='__DOCUMENT_PAGE__';
    private static function requireValid(bool $condition):void {
        if (!$condition) throw new RuntimeException('release');
    }
    private static function read(string $path):?string {
        self::requireValid(!is_link($path));
        if (!file_exists($path)) return null;
        self::requireValid(is_file($path)&&stat($path)['nlink']===1&&filesize($path)<1048576);
        $content=file_get_contents($path);
        self::requireValid(is_string($content));
        return $content;
    }
    private static function write(string $base,string $dest,string $content,int $mode,?string $old):void {
        $path=$base.'/.install-'.bin2hex(random_bytes(16));
        $out=fopen($path,'xb');
        self::requireValid((bool)$out);
        try {
            self::requireValid(fwrite($out,$content)===strlen($content)&&fflush($out));
            fclose($out);
            self::requireValid(self::read($path)===$content&&self::read($dest)===$old);
            self::requireValid(chmod($path,$mode)&&rename($path,$dest));
        } finally {
            if (is_resource($out)) fclose($out);
            if (file_exists($path)) unlink($path);
        }
    }
    public static function install(string $web,string $base,string $pin,bool $documentsOnly=false):void {
        self::requireValid(PHP_SAPI==='cli'&&realpath($base)===$base&&realpath($web)===$web&&
            is_dir($base)&&is_dir($web)&&(fileperms($base)&0077)===0);
        umask(0077);
        $file=$web.'/requisites.html';
        $old=self::read($file);
        self::requireValid($old!==null&&Accounts::operator($old,$pin)!=='');
        $upgrade=!Accounts::documentsMatch($old,true);
        $layout=!$upgrade&&!str_contains($old,'href="#age"')&&!str_contains($old,'<link rel="icon" href="data:,">');
        if ($documentsOnly&&!$upgrade&&!$layout) return;
        $iconsOnly=!$upgrade&&str_contains($old,'<link rel="icon" href="data:,">');
        if ($upgrade||$iconsOnly||$layout) {
            self::requireValid(($layout||$iconsOnly||Accounts::documentsMatch($old,true,true))&&
                preg_match('~<dt>Самозанятый</dt><dd>([^<]+)</dd>~u',$old,$name)===1&&
                preg_match('~<dt>ИНН</dt><dd>(\d{12})</dd>~u',$old,$inn)===1&&
                preg_match('~<dt>Электронная почта</dt><dd><a href="mailto:([^"]+@[^"]+)">~u',$old,$email)===1);
            $owner=['__NAME__'=>$name[1],'__EMAIL__'=>$email[1],'__INN__'=>$inn[1]];
            $normalized=strtr(str_replace("\r\n","\n",$old),array_flip($owner));
            $expected=$layout?self::BEFORE_SUPPORT:($iconsOnly?
                (str_contains($old,'href="#age"')?self::BEFORE_ICONS:self::LEGACY_ICONS):self::SOURCE);
            self::requireValid(hash('sha256',trim($normalized))===$expected);
            $new=strtr(gzdecode(base64_decode(self::PAGE,true),524288),$owner);
            self::requireValid(Accounts::documentsMatch($new,true)&&Accounts::operator($new,$pin)!=='');
            if ($iconsOnly) {
                // Не затрагиваем ни текст, ни реквизиты, ни даже исходный формат перевода строк.
                $links=str_contains($old,"\r\n")?str_replace("\n","\r\n",self::ICON_LINKS):self::ICON_LINKS;
                $new=str_replace('<link rel="icon" href="data:,">',$links,$old);
            }
            $backup=$base.($layout?'/requisites-v27-before-support.html':
                ($iconsOnly?'/requisites-v27-before-icons.html':'/requisites-v26.html'));
            $saved=self::read($backup);
            if ($saved===null) self::write($base,$backup,$old,0600,null);
            self::requireValid(self::read($backup)===$old&&(fileperms($backup)&0777)===0600);
        }
        if ($documentsOnly) {
            self::write($base,$file,$new,fileperms($file)&0644,$old);
            return;
        }
        $pack=json_decode(gzdecode(base64_decode(self::BUNDLE,true),524288),true,8,JSON_THROW_ON_ERROR);
        $state=$base.'/app-assets.json';
        $prev=self::read($state);
        $managed=json_decode($prev??'{}',true,8,JSON_THROW_ON_ERROR);
        $next=$updates=[];
        foreach (self::APP as $name) {
            $bytes=base64_decode($pack[$name],true);
            self::requireValid(is_string($bytes)&&$bytes!=='');
            $present=self::read($web.'/'.$name);
            $next[$name]=hash('sha256',$bytes);
            if ($present===$bytes) continue;
            self::requireValid($present===null||hash('sha256',$present)===($managed[$name]??null));
            $updates[$name]=[$bytes,$present];
        }
        foreach ($updates as $name=>[$bytes,$present]) self::write($base,$web.'/'.$name,$bytes,0644,$present);
        if ($next!==$managed) self::write($base,$state,json_encode($next,JSON_THROW_ON_ERROR),0600,$prev);
        // Документы переключаются последними, только с точно известной предыдущей редакции.
        if ($upgrade||$iconsOnly||$layout) self::write($base,$file,$new,fileperms($file)&0644,$old);
    }
}
