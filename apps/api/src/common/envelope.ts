/** 响应包络与错误文案的单一事实源：成功 code=0，错误 code 为 HTTP 状态码、data 为 null。 */
export const errorMessages: Record<number, string> = {
  400: '参数无效',
  401: '请登录后查看',
  403: '需要管理员权限',
  404: '接口不存在',
  429: '请求过于频繁',
  500: '服务器内部错误',
  503: '暂无已发布数据，请检查采集状态',
}

export function envelope(status: number, data: unknown) {
  return { code: status === 200 ? 0 : status, message: errorMessages[status] ?? 'success', data }
}