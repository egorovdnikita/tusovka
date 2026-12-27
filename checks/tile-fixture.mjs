// Тестовая сетка 256×256, собранная в памяти. Не содержит географических данных.
import {deflateSync,crc32} from 'node:zlib';
function chunk(tag,data){
  const block=Buffer.alloc(12+data.length);
  block.writeUInt32BE(data.length);
  block.write(tag,4);
  data.copy(block,8);
  block.writeUInt32BE(crc32(block.subarray(4,-4)),block.length-4);
  return block;
}
const pixels=Buffer.alloc(256*769);
for(let y=0;y<256;y++)for(let x=0;x<256;x++)
  pixels.writeUIntBE((x===0||y===0)?0x97b5ac:x%32&&y%32?0xedf2ef:0xdbe4df,y*769+1+x*3,3);
export const grid=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',Buffer.from('00000100000001000802000000','hex')),
  chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
export const response=()=>new Response(grid,{headers:{'Content-Type':'image/png'}});
