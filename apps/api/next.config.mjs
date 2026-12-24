export default {
  serverExternalPackages: ['better-auth', '@prisma/client'],
  poweredByHeader: false,
  async headers() {
    return [{source:'/api/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'Referrer-Policy',value:'same-origin'}]}]
  }
}
