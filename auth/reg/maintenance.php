<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit(1);
ini_set('display_errors','0');
try {
    require __DIR__.'/Service.php';
    $c=require __DIR__.'/config.php';
    $accounts=connectAccounts($c,static function(){throw new RuntimeException();});
    if (($argv[1] ?? '')==='cleanup') {
        $accounts->cleanup();
    } elseif (($argv[1] ?? '')==='check') {
        $accounts->current(str_repeat('0',64));
        providerRequest($c,'auth');
        $number='79990000000';
        checkReceipt(providerRequest($c,'sms/testsend',smsMessage($c,$number,'000000')),$number);
        if ((providerRequest($c,'balance')['balance'] ?? 0)<=0) throw new RuntimeException();
        echo "Запросы приняты. Реальная доставка и модерация не проверялись.\n";
    } else exit(1);
} catch (Throwable) {
    fwrite(STDERR,"Проверьте конфигурацию, схему базы и доступ к SMS Aero.\n");
    exit(1);
}
