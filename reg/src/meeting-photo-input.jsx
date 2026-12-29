import {createElement} from '../vendor/ui.js';
import {api} from '../src/api.mjs';

// Выбор и подготовка обложки происходят в браузере. Отправляет её только полная форма.
export function MeetingPhotoInput({inputRef,busy,setBusy,setError,onPhoto}){
  async function selectPhoto(event){
    const input=event.currentTarget;
    const file=input.files[0];
    if(!file||busy)return;
    input.value=''; // Повторный выбор того же файла тоже должен вызвать change.
    if(file.size>12*1024*1024){
      setError('Выбери фото до 12 МБ');
      return;
    }
    if(!/^image\/(png|jpeg|webp|avif)$/i.test(file.type)){
      setError('Формат фото не подходит');
      return;
    }
    setBusy(true);
    setError('');
    try{
      const image=await api.thumbnail(file);
      onPhoto(image);
    }catch{
      setError('Выбери фото заново');
    }finally{
      setBusy(false);
    }
  }
  return <input type="file" name="photo" ref={inputRef} hidden disabled={busy}
    accept="image/jpeg,image/png,image/webp,image/avif" onChange={selectPhoto}/>;
}
