import {identity} from '../../../../auth'
import {access} from '../../../../policy'
import {prisma} from '../../../../store'
import {marketView,sentimentView,fundsView} from '../../../../queries'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const requests=new Map<string,number>()
let minute=0
function allowed(ip:string){
  const now=Math.floor(Date.now()/60000)
  if(now!==minute){requests.clear();minute=now}
  const count=(requests.get(ip)??0)+1
  requests.set(ip,count);return count<=60
}
const endpoints=new Set(['market/overview','market/indices','market/distribution','market/breadth','market/earnings','market/history','market/comparison',
  'funds/overview','funds/turnover','funds/margin','funds/etf','sentiment/overview','sentiment/score','sentiment/history','sentiment/adl','sentiment/limits','sentiment/streaks','sentiment/detail','admin/collection','admin/coverage','admin/users'])
const errors:Record<number,string>={400:'参数无效',401:'请登录后查看',403:'需要管理员权限',404:'接口不存在',429:'请求过于频繁',503:'暂无已发布数据，请检查采集状态'}
function reply(data:unknown,status=200,publicData=false){
  return Response.json({code:status===200?0:status,message:errors[status]??'success',data},{status,headers:{
    'Cache-Control':publicData?'public, max-age=60':'private, no-store','Vary':'Cookie'}})
}
export async function GET(req:Request,ctx:{params:Promise<{path:string[]}>}){
  const key=(await ctx.params).path.join('/')
  if(key==='health')return reply({status:'ok'})
  if(!endpoints.has(key))return reply(null,404)
  if(!allowed(process.env.TRUST_PROXY==='1'?req.headers.get('x-real-ip')||'local':'local'))return reply(null,429)
  const params=new URL(req.url).searchParams
  const keys=key==='funds/etf'?['sort','limit','page']:['period']
  const page=Number(params.get('page')??1)
  if(!Number.isInteger(page)||page<1||page>10000)return reply(null,400)
  if([...params.keys()].some(k=>!keys.includes(k)||params.getAll(k).length>1))return reply(null,400)
  const sort=params.get('sort')??'scale',limit=Number(params.get('limit')??20)
  if(!['scale','change'].includes(sort)||!Number.isInteger(limit)||limit<1||limit>100)return reply(null,400)
  const period=Number(params.get('period')??(key==='market/comparison'?1250:20))
  const session=req.headers.has('cookie')?await (await identity()).auth.api.getSession({headers:req.headers}):null
  const member=!!session,admin=session?.user.role==='admin'
  if(!member&&page>1)return reply(null,401)
  const status=access(key,period,member,admin)
  if(status!==200)return reply(null,status)
  if(key==='admin/users')return reply(await prisma.user.findMany({select:{id:true,name:true,email:true,role:true},take:100,orderBy:{createdAt:'desc'}}))
  if(key==='admin/collection')return reply(await prisma.collectionLog.findMany({take:100,orderBy:{tradeDate:'desc'}}))
  if(key==='admin/coverage')return reply(await prisma.dataQuality.findMany({take:100,orderBy:{tradeDate:'desc'}}))
  const [section,field]=key.split('/')
  const result=await prisma.$transaction(async tx=>{
    const release=await tx.dataRelease.findUnique({where:{section:section==='funds'?'funds':'market'}})
    if(!release)return null
    const date=release.tradeDate
    if(section==='market')return marketView(tx,field,date,period)
    if(section==='sentiment')return sentimentView(tx,field,date,period,member)
    const data=await fundsView(tx,field,date,period,member,sort,limit,page)
    return field==='overview'?{...data,updatedAt:release.updatedAt}:data
  },{isolationLevel:'RepeatableRead',timeout:15000})
  return result==null?reply(null,503):reply(result,200,!member&&!req.headers.has('cookie'))
}
