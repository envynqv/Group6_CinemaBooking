// Actual browser measurements. Requires the project stack and installed Chromium.
import {chromium} from '@playwright/test';
const core=process.env.TEST_API_URL||'http://localhost:3000';
const web=process.env.TEST_WEB_URL||'http://localhost:5173';
const runs=Number(process.env.MEASURE_RUNS||5);
if(!Number.isInteger(runs)||runs<1||runs>30)throw Error('MEASURE_RUNS must be 1..30');
const response=await fetch(core+'/movies?pageSize=1');
if(!response.ok)throw Error('Core is not available: '+response.status);
const movie=(await response.json()).items[0];
if(!movie)throw Error('No movie for benchmark');
const browser=await chromium.launch();
const results={csr:[],ssr:[]};
try{
  for(let i=0;i<runs;i++){
    // Alternate the order, use a fresh browser context/cache for each measurement.
    for(const mode of i%2?['ssr','csr']:['csr','ssr']){
      const context=await browser.newContext({viewport:{width:1280,height:800}});
      try{
        const page=await context.newPage();
        await page.goto(mode==='csr'?web+'/movies/'+movie.id:core+'/share/movies/'+movie.id,{waitUntil:'domcontentloaded'});
        await page.getByRole('heading', {name: movie.title, exact: true, level: 1}).waitFor({state: 'visible'});
        const metrics=await page.evaluate(()=>{
          const nav=performance.getEntriesByType('navigation')[0];
          return {titleVisibleMs:Math.round(performance.now()),ttfbMs:Math.round(nav.responseStart-nav.requestStart),
            domContentLoadedMs:Math.round(nav.domContentLoadedEventEnd),
            resourcesAtTitle:performance.getEntriesByType('resource').length};
        });
        results[mode].push(metrics);
      }finally{await context.close();}
    }
  }
  const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;};
  const summary=Object.fromEntries(Object.entries(results).map(([mode,data])=>[mode,Object.fromEntries(Object.keys(data[0]).map(k=>[k,median(data.map(d=>d[k]))]))]));
  console.log(JSON.stringify({date:new Date().toISOString(),movieId:movie.id,runs,viewport:'1280x800',
    caveat:'SSR is a share-page summary, CSR also includes interactive catalog and showtimes; not equivalent full pages. Local/Vite results are not cloud or Lighthouse scores.',summary,results},null,2));
}finally{await browser.close();}
