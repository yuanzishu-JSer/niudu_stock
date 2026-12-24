import { identity } from '../../../../auth'
export const runtime='nodejs'
async function handle(request:Request){return (await identity()).auth.handler(request)}
export {handle as GET,handle as POST}
