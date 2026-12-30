<?php
declare(strict_types=1);

// Общий шаблон для mail() и sendmail. В письме нет адреса получателя, ссылок и внешних ресурсов.
final class CodeEmail {
    private const HTML = <<<'MAIL_TEMPLATE'
__MAIL_HTML__
MAIL_TEMPLATE;
    private const APP='__MAIL_APP_ICON__';
    private const LOGIN='__MAIL_LOGIN__';
    private const EDIT='__MAIL_EDIT__';
    private const DELETE='__MAIL_DELETE__';

    public static function compose(string $code,bool $deleting,bool $editing):array {
        if (!preg_match('/^[0-9]{6}$/D',$code)||($deleting&&$editing)) throw new RuntimeException();
        [$title,$instruction,$warning,$help,$hero]=match(true) {
            $deleting=>[
                'Удаление профиля','Код действует 5 минут.',
                'Профиль и твои встречи удалятся навсегда.',
                'Если ты не запрашивал удаление, не вводи код. Никому его не сообщай.',self::DELETE
            ],
            $editing=>[
                'Изменение профиля','Чтобы сохранить изменения, введи код в течение 5 минут.',
                'Никому не сообщай код, даже поддержке.',
                'Если ты не меняешь профиль, не вводи код.',self::EDIT
            ],
            default=>[
                'Код для входа','Введи его на сайте в течение 5 минут.',
                'Никому не сообщай код, даже поддержке.',
                'Если ты не запрашивал код, ничего делать не нужно.',self::LOGIN
            ]
        };
        $preview=$instruction.' '.$warning;
        $plain="Тусовка · $title\r\n\r\n$instruction\r\n\r\n$code\r\n\r\n$warning\r\n$help";
        $id=bin2hex(random_bytes(12));
        $appId="app-$id@__REG_HOST__";
        $heroId="hero-$id@__REG_HOST__";
        $html=strtr(self::HTML,[
            '{{title}}'=>$title,'{{instruction}}'=>strtr($instruction,['5 минут'=>'5&nbsp;минут','в течение'=>'в&nbsp;течение']),'{{warning}}'=>$warning,
            '{{help}}'=>$help,'{{preview}}'=>$preview,'{{code}}'=>$code,'{{app}}'=>$appId,'{{hero}}'=>$heroId
        ]);
        $outer='alt-'.$id;
        $inner='rel-'.$id;
        $headers=['From'=>'=?UTF-8?B?'.base64_encode('Тусовка').'?= <'.SENDER.'>',
            'MIME-Version'=>'1.0','Auto-Submitted'=>'auto-generated',
            'Content-Type'=>'multipart/alternative; boundary="'.$outer.'"'];
        // Изображения принадлежат только HTML-версии. У каждой части своя кодировка.
        $body="--$outer\r\n".self::text('plain',$plain).
            "--$outer\r\nContent-Type: multipart/related; type=\"text/html\"; boundary=\"$inner\"\r\n\r\n".
            "--$inner\r\n".self::text('html',str_replace("\n","\r\n",str_replace("\r",'',$html))).
            "--$inner\r\n".self::image($appId,self::APP).
            "--$inner\r\n".self::image($heroId,$hero).
            "--$inner--\r\n--$outer--\r\n";
        return ['headers'=>$headers,'subject'=>'=?UTF-8?B?'.base64_encode($title).'?=','body'=>$body];
    }

    private static function text(string $type,string $content):string {
        return "Content-Type: text/$type; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n".
            chunk_split(base64_encode($content),76,"\r\n");
    }
    private static function image(string $id,string $base64):string {
        return "Content-Type: image/png\r\nContent-ID: <$id>\r\nContent-Disposition: inline\r\n".
            "Content-Transfer-Encoding: base64\r\n\r\n".chunk_split($base64,76,"\r\n");
    }
}
