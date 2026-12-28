import {createElement} from '../vendor/ui.js';
import {api} from '../src/api.mjs';
import {resizePhoto} from '../src/meetings.mjs';

// Выбор и подготовка обложки происходят в браузере. Отправляет её только полная форма.
export function MeetingPhotoInput({inputRef,busy,setBusy,setError,onPhoto}){
  async function selectPhoto(event){
    const input=event.currentTarget;
    const file=input.files[0];
    if(!file||busy)return;
    input.value=''; // Повторный выбор того же файла тоже должен вызвать change.
    if(file.size>12*1024*1024){
      setError('Выберите фото до 12 МБ.');
      return;
    }
    setBusy(true);
    setError('');
    try{
      const image=await (api.board?api.thumbnail(file):resizePhoto(file));
      onPhoto(image);
    }catch{
      setError('Не удалось открыть фото. Выберите JPEG, PNG, WebP или AVIF.');
    }finally{
      setBusy(false);
    }
  }
  return <input type="file" name="photo" ref={inputRef} hidden disabled={busy}
    accept="image/jpeg,image/png,image/webp,image/avif" onChange={selectPhoto}/>;
}
