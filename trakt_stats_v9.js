// Trakt stats 计算: 非 VIP 账号 stats 接口返回全 0,用 sync/watched 真实数据计算填充
const headers = {};
for (const k in $request.headers) {
  const lk = k.toLowerCase();
  if (["authorization","trakt-api-key","trakt-api-version","content-type"].includes(lk)) headers[k] = $request.headers[k];
}
function get(path){return new Promise(res=>{$httpClient.get({url:"https://apiz.trakt.tv"+path,headers},(e,r,d)=>{try{res(JSON.parse(d))}catch(_){res(null)}})})}
(async()=>{
  let body; try{body=JSON.parse($response.body)}catch(_){$done({});return}
  const [movies,shows,hist]=await Promise.all([get("/sync/watched/movies"),get("/sync/watched/shows"),get("/sync/history/episodes?limit=1000")]);
  if(Array.isArray(movies)){
    body.movies.watched=movies.length;
    body.movies.plays=movies.reduce((a,m)=>a+(m.plays||1),0);
  }
  if(Array.isArray(shows)){
    body.shows.watched=shows.length; body.shows.plays=shows.length;
    let ep=0,plays=0;
    for(const s of shows) for(const se of (s.seasons||[])) for(const e of (se.episodes||[])){ep++;plays+=e.plays||1}
    if(ep===0&&Array.isArray(hist))ep=hist.length; body.episodes.watched=ep; body.episodes.plays=plays; body.seasons.watched=shows.reduce((a,x)=>a+((x.seasons||[]).length),0);
  }
  body.shows.collected=body.shows.watched; body.episodes.collected=body.episodes.watched; body.seasons.plays=body.seasons.watched; body.total_plays=(body.movies.plays||0)+(body.episodes.plays||0);
  $done({body:JSON.stringify(body)});
})();
