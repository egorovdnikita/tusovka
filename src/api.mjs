// В статическую сборку транспорт локального API не попадает.
export const staticDemo=true;
const disabled=async()=>{throw Error('В демо нет серверного хранения.');};
export const api={list:disabled,save:disabled,interest:disabled,report:disabled};
