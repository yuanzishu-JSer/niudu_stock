/**
 * 接口访问策略（权限规则唯一事实源）：
 * - period 必须是 1..1250 的整数，否则 400；
 * - admin/* 仅管理员：匿名 401，普通会员 403；
 * - 游客仅可访问 period<=20 且非会员专属路由（comparison 与 sentiment 的 detail/limits/streaks），否则 401。
 */
export function access(key:string,period:number,member:boolean,admin=false){
  if(!Number.isInteger(period)||period<1||period>1250) return 400
  if(key.startsWith('admin/'))return admin?200:member?403:401
  if(!member && (period>20||['market/comparison','sentiment/detail','sentiment/limits','sentiment/streaks'].includes(key)))return 401
  return 200
}
