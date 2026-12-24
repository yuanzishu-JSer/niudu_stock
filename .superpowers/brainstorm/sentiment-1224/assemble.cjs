const fs=require('fs'),read=f=>fs.readFileSync(f,'utf8');
const top=read('content/twin-750-250.html').replace('市场情绪　','市场情绪　').replace('站上月均线','站上 20 日均线').replace('对照此前 750 个交易日</small>','含 ST · 前 750 日</small>').replace('对照此前 250 个交易日</small>','剔除 ST、*ST · 前 250 日</small>');
const mid=read('trends.fragment').replace(/<p style="margin-bottom:0.*?<\/p>/,'').replace('模拟数据 · 沪深','沪深').replace('id="indexLayer"','id="indexLayer" preserveAspectRatio="none"').replace('box.onpointermove=',`if(id==='adPlot')box.firstChild.setAttribute('preserveAspectRatio','none');box.onpointermove=`).replace('3*Math','3*Math');
const raw=read('content/groups-ladder.html'),bottom=raw.slice(0,raw.indexOf('<article><header><strong>短线投机')).replace(/<header><strong>市场情绪 · 短线复盘.*?<\/header>/,'<small>沪深 A 股 · 按日剔除 ST、*ST</small>')+read('compact.fragment')+raw.slice(raw.indexOf('<script>')).replace(/\$\('ladder'\).*?;render\(\)/,'render()');
const ranges=[['近1年 · 250日','近3年 · 750日','近5年 · 1250日'],['近3个月 · 60日','近半年 · 120日','近1年 · 250日']];
let group=0;
const overview=top.replaceAll('<br><small class="row">',()=>{
 const i=group++,scores=[[85,70,56],[18,26,30]][i];
 return `<div class="refs">${ranges[i].map((label,j)=>`<div class="${j===i+1?'main-ref':''}"><small>${label}</small><br><b>${scores[j]} 分</b>${j===i+1?' · 主':''}</div>`).join('')}</div><small class="row">`;
}).replace('近 20 个交易日','主温度走势 · 近 20 个交易日').replace('全市场对照此前 750','各卡片的三组分数只改变历史参照长度，分项得分、昨日变化和曲线均采用主窗口。全市场主温度对照此前 750');
const doc='<style>#twin .refs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:13px 0;font-size:13px}#twin .refs div{padding:6px 1px;text-align:center;border-radius:6px;background:#f5f7fb}#twin .refs .main-ref{background:#e3edfc;color:#214f9e}#twin .refs small{font-size:11px}</style>'+overview+mid+bottom;
for(const m of doc.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(m[1]);
fs.writeFileSync('content/sentiment-multi.html',doc);
fs.writeFileSync('../../../docs/superpowers/specs/2026-12-24-market-sentiment-preview.html','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>市场情绪 · 交互原型</title><style>body{margin:0 auto;max-width:1140px;background:#f2f5fa}*{box-sizing:border-box}</style><body>'+doc+'</body></html>');
