import 'reflect-metadata'
import { expect, test } from 'vitest'
import { prisma as db, publish,dateOf } from '../src/store'
import { decode } from '../src/tushare'
import { access } from '../src/policy'
import { engine, percentile } from '../src/metrics'
import { initialize, resetIdentity } from '../src/auth'
import { collect } from '../src/collect'
import { compute } from '../src/compute'
import { funds } from '../src/funds'
import { fundsView } from '../src/queries'
import { FundsService } from '../src/modules/funds/funds.service'
import { createApiApp } from '../src/bootstrap'

const integration=test.runIf(process.env.MYSQL_TEST==='1'&&new URL(process.env.DATABASE_URL!).pathname==='/stock_dev_prisma_test')
integration('funds publication, guest cap and independent market-wide NAV ordering',async()=>{
  const codes=Array.from({length:21},(_,i)=>'5100'+String(i).padStart(2,'0')+'.SH')
  const dates=['20260105','20260106']
  await funds(db,async (name,p)=>{
    switch(name){
      case 'trade_cal':return dates.map(cal_date=>({cal_date}))
      case 'daily_info':return dates.map(trade_date=>({trade_date,ts_code:p.ts_code,amount:100}))
      case 'margin':return [{trade_date:dates[0],rzye:2e8,rzmre:1e8,rzche:5e7}]
      case 'fund_basic':return codes.map(ts_code=>({ts_code,name:'测试ETF'}))
      case 'fund_share':return codes.flatMap((ts_code,i)=>dates.map(trade_date=>({ts_code,trade_date,fd_share:(i+1)*10000})))
      case 'fund_nav':return codes.map((ts_code,i)=>({ts_code,nav_date:p.nav_date,unit_nav:i===0&&p.nav_date===dates[1]?1.5:1}))
      default:throw Error(name)
    }
  },dates[1])
  const data = await new FundsService().etf('change', 20, 1, false) as { rows: { code: string, scale: number }[] }
  expect(data.rows).toHaveLength(10)
  expect(data.rows[0]).toMatchObject({code:codes[20],scale:21})
  const page=await fundsView(db,'etf',dateOf(dates[1]),20,true,'change',20)
  expect(page).toMatchObject({total:21,covered:21})
  if(!('rows' in page)||!page.rows)throw Error('missing ranking')
  expect(page.rows[0]).toMatchObject({code:codes[0],navChangePct:50})
  expect(await fundsView(db,'margin',dateOf(dates[1]),20,false,'scale',10)).toEqual([{date:'2026-01-05',sh:{balance:2,buy:1,repay:.5},sz:{balance:2,buy:1,repay:.5}}])
})
integration('email registration creates a member session and sign out revokes it',async()=>{
  const {auth}=await initialize(true)
  await db.user.deleteMany({where:{email:'user@example.org'}})
  const base='http://127.0.0.1:5173'
  const post=(path:string,body:object,cookie='')=>auth.handler(new Request(base+'/api/auth/'+path,{method:'POST',headers:{'content-type':'application/json',origin:base,cookie},body:JSON.stringify(body)}))
  const r=await post('sign-up/email',{name:'Test',email:'user@example.org',password:'test-password-123'})
  expect(r.status).toBe(200)
  const cookie=r.headers.get('set-cookie')!.split(';')[0]
  const session=()=>auth.api.getSession({headers:new Headers({cookie})})
  expect((await session())?.user.role).toBe('member')
  expect((await post('sign-out',{},cookie)).status).toBe(200)
  expect(await session()).toBeNull()
  await db.user.deleteMany({where:{email:'user@example.org'}})
})

integration('offline provider to release, resume, failed force-refresh preserves last results',async()=>{
  const day='20250102',id={trade_date:day,ts_code:'600001.SH'}
  await db.collectionLog.deleteMany({where:{dataset:'market'}})
  let calls=0,bad=false
  const run=(force=false)=>collect(db,async(name,p)=>{
    switch(name){
      case 'trade_cal':return [{cal_date:day,pretrade_date:'20241231'}]
      case 'stock_basic':return p.list_status==='L'?[{ts_code:p.exchange==='SSE'?id.ts_code:'200001.SZ',name:'测试',list_date:'20010101',list_status:'L'}]:[]
      case 'daily':calls++;return [{...id,open:10,high:11,low:10,close:11,pre_close:10,pct_chg:10}]
      case 'adj_factor':return [{...id,adj_factor:bad?0:1}]
      case 'stk_limit':return [{...id,up_limit:11,down_limit:9}]
      case 'index_daily':return [{trade_date:day,close:101,pre_close:100}]
      case 'index_dailybasic':return [{trade_date:day,total_mv:75181869806912.12,pe_ttm:14}]
      default:return []
    }
  },day,1,force)
  await run();await run();expect(calls).toBe(1)
  expect(await compute(db)).toBe(true)
  expect((await db.marketSummary.findFirstOrThrow()).up).toBe(1)
  expect(await db.marketLimit.count()).toBe(0)
  expect((await db.indexMetrics.findFirstOrThrow()).marketCap?.toNumber()).toBeCloseTo(751818.698)
  bad=true;await expect(run(true)).rejects.toThrow(/复权/)
  await expect(compute(db)).rejects.toThrow(/未完成/)
  expect((await db.dataRelease.findUniqueOrThrow({where:{section:'market'}})).tradeDate).toEqual(dateOf(day))
})

integration('only complete publication replaces the previous version',async()=>{
  const d=dateOf('20260102')
  await publish(db,'test',d,d)
  await expect(publish(db,'test',d,dateOf('20260101'))).rejects.toThrow(/回退/)
  expect((await db.dataRelease.findUniqueOrThrow({where:{section:'test'}})).tradeDate).toEqual(d)
})

integration('HTTP end-to-end keeps envelope, cache, member/admin access and rate limit',async()=>{
  const app=await createApiApp({logger:false})
  const savedUrl=process.env.BETTER_AUTH_URL
  const savedSecret=process.env.BETTER_AUTH_SECRET
  const email='http-e2e@example.org'
  try{
    await app.listen(0,'127.0.0.1')
    const base=await app.getUrl()
    process.env.BETTER_AUTH_URL=base
    if(!savedSecret?.trim())process.env.BETTER_AUTH_SECRET='http-e2e-only-secret-0123456789abcdef0123456789abcdef'
    resetIdentity()
    const get=(path:string,cookie='')=>fetch(base+path,{headers:cookie?{cookie}:{}})
    await db.user.deleteMany({where:{email}})
    const health=await get('/api/v1/health')
    expect(health.status).toBe(200)
    expect(health.headers.get('cache-control')).toBe('private, no-store')
    expect(await health.json()).toEqual({code:0,message:'success',data:{status:'ok'}})

    const overview=await get('/api/v1/market/overview')
    expect(overview.status).toBe(200)
    expect(overview.headers.get('cache-control')).toBe('public, max-age=60')
    expect(overview.headers.get('vary')).toBe('Cookie')
    const body=await overview.json()
    expect(body.code).toBe(0)
    expect(body.message).toBe('success')
    expect(body.data.date).toBe('20250102')

    expect((await get('/api/v1/market/unknown')).status).toBe(404)
    const bad=await get('/api/v1/funds/etf?sort=bad')
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({code:400,message:'参数无效',data:null})
    const guest=await get('/api/v1/market/history?period=21')
    expect(guest.status).toBe(401)
    expect(await guest.json()).toEqual({code:401,message:'请登录后查看',data:null})
    expect((await get('/api/v1/admin/users')).status).toBe(401)

    const signup=await fetch(base+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({name:'E2E',email,password:'e2e-password-123'})})
    expect(signup.status).toBe(200)
    const cookie=signup.headers.get('set-cookie')!.split(';')[0]
    const member=await get('/api/v1/market/history?period=21',cookie)
    expect(member.status).toBe(200)
    expect(member.headers.get('cache-control')).toBe('private, no-store')
    expect(member.headers.get('vary')).toBe('Cookie')
    expect((await member.json()).code).toBe(0)
    const memberOverview=await get('/api/v1/market/overview',cookie)
    expect(memberOverview.status).toBe(200)
    expect(memberOverview.headers.get('cache-control')).toBe('private, no-store')
    expect(memberOverview.headers.get('vary')).toBe('Cookie')
    const forbidden=await get('/api/v1/admin/users',cookie)
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toEqual({code:403,message:'需要管理员权限',data:null})
    const signout=await fetch(base+'/api/auth/sign-out',{method:'POST',headers:{origin:base,cookie}})
    expect(signout.status).toBe(200)
    expect((await get('/api/v1/market/history?period=21',cookie)).status).toBe(401)

    const minute=Math.floor(Date.now()/60000)
    const codes:number[]=[]
    for(let i=0;i<61;i++)codes.push((await get('/api/v1/market/history?period=21')).status)
    if(Math.floor(Date.now()/60000)===minute){
      expect(codes.at(-1)).toBe(429)
      expect(codes.filter(c=>c===429).length).toBeGreaterThan(0)
    }
  }finally{
    resetIdentity()
    if(savedUrl===undefined)delete process.env.BETTER_AUTH_URL
    else process.env.BETTER_AUTH_URL=savedUrl
    if(savedSecret===undefined)delete process.env.BETTER_AUTH_SECRET
    else process.env.BETTER_AUTH_SECRET=savedSecret
    try{await db.user.deleteMany({where:{email}})}catch{}
    await app.close()
  }
})
test('response uses provider field order and rejects truncated records',()=>{
  expect(decode({code:0,data:{fields:['close','code'],items:[[12,'A']]}})).toEqual([{code:'A',close:12}])
  expect(()=>decode({code:0,data:{fields:['close'],items:[[]]}})).toThrow()
  expect(()=>decode({code:2002,msg:'private'})).toThrow(/2002/)
})
test('public requests cannot select member data',()=>{
  expect(access('market/history',21,false)).toBe(401)
  expect(access('market/history',20,false)).toBe(200)
  expect(access('market/comparison',5,false)).toBe(401)
  expect(access('sentiment/detail',1,false)).toBe(401)
  expect(access('market/history',1251,true)).toBe(400)
  expect(access('admin/users',1,true)).toBe(403)
})
test('mid-rank, actual limits, consecutive boards and adjusted observations',()=>{
  expect(percentile([1,2,2,3],2)).toBe(50)
  const step=engine()
  const q={code:'600001.SH',open:10,close:11,high:11,low:10,prev:10,factor:1,upper:11,lower:9,eligible:true,mature:true}
  const day=step([q,{...q,code:'600002.SH',eligible:false}])
  expect(day.breadth.limitUp).toBe(2)
  expect(day.detail.limitUpCount).toBe(1)
  expect(step([q]).detail.maxBoard).toBe(2)
  step([q]);step([q])
  expect(step([{...q,close:6,factor:2}]).trend.maAbovePct[5]).toBe(100)
})
