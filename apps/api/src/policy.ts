export function access(key:string,period:number,member:boolean,admin=false){
  if(!Number.isInteger(period)||period<1||period>1250) return 400
  if(key.startsWith('admin/'))return admin?200:member?403:401
  if(!member && (period>20||['market/comparison','sentiment/detail','sentiment/limits','sentiment/streaks'].includes(key)))return 401
  return 200
}
