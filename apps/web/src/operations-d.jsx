import React,{useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {BarChart,Bar,XAxis,YAxis,Tooltip,ResponsiveContainer} from 'recharts';
import {api} from './api';
import {Card,Button,Field,ErrorText} from './ui';
import {money,dateTime} from '@cinema/shared';
import './operations-d.css';

const emptyFilters={from:'',to:'',cinemaId:'',movieId:''};
const queryString=values=>new URLSearchParams(Object.entries(values).filter(([,v])=>v!==''&&v!==undefined)).toString();
const displayPercent=n=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(n)+'%';
const showStatus={draft:'Nháp',on_sale:'Mở bán',started:'Đang chiếu',completed:'Hoàn thành'};

function Dashboard({user}){
  const [filters,setFilters]=useState(emptyFilters),[applied,setApplied]=useState(emptyFilters);
  const stats=useQuery({queryKey:['stats-d',user.id,applied],queryFn:()=>api('/operations/stats?'+queryString(applied))});
  const cinemas=useQuery({queryKey:['cinemas-d'],queryFn:()=>api('/cinemas?pageSize=100'),enabled:user.role==='admin'});
  const movies=useQuery({queryKey:['movies-d'],queryFn:()=>api('/movies?pageSize=100')});
  const totals=(stats.data||[]).reduce((a,b)=>({revenue:a.revenue+b.revenue,tickets:a.tickets+b.tickets,bookings:a.bookings+b.bookings,capacity:a.capacity+b.capacity}),{revenue:0,tickets:0,bookings:0,capacity:0});
  const rate=totals.capacity?totals.tickets/totals.capacity*100:0;
  return <><h2>Dashboard doanh thu</h2><Card>
    <form className="d-filters" onSubmit={e=>{e.preventDefault();setApplied({...filters});}}>
      <Field label="Từ ngày"><input type="date" value={filters.from} onChange={e=>setFilters({...filters,from:e.target.value})}/></Field>
      <Field label="Đến ngày"><input type="date" min={filters.from||undefined} value={filters.to} onChange={e=>setFilters({...filters,to:e.target.value})}/></Field>
      {user.role==='admin'&&<Field label="Rạp"><select value={filters.cinemaId} onChange={e=>setFilters({...filters,cinemaId:e.target.value})}><option value="">Tất cả</option>{(cinemas.data||[]).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <Field label="Phim"><select value={filters.movieId} onChange={e=>setFilters({...filters,movieId:e.target.value})}><option value="">Tất cả</option>{(movies.data?.items||[]).map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></Field>
      <Button>Lọc thống kê</Button><Button type="button" className="secondary" onClick={()=>{setFilters(emptyFilters);setApplied(emptyFilters);}}>Xóa bộ lọc</Button>
    </form>
    <ErrorText error={stats.error||cinemas.error||movies.error}/>
    {stats.isPending?<p role="status">Đang tải thống kê…</p>:stats.data&&<>
      <div className="d-metrics">
        <div><span>Doanh thu</span><strong>{money(totals.revenue)}</strong></div>
        <div><span>Vé xác nhận</span><strong>{totals.tickets}</strong></div>
        <div><span>Đơn xác nhận</span><strong>{totals.bookings}</strong></div>
        <div><span>Tỷ lệ lấp đầy</span><strong>{displayPercent(rate)}</strong></div>
      </div>
      <p className="d-muted">Doanh thu gồm vé và combo đã xác nhận, không gồm đơn đã hủy. Lấp đầy = ghế bán / tổng ghế của các suất đã mở bán.</p>
      {stats.data.length>0?<><div className="d-chart"><ResponsiveContainer width="100%" height={260}><BarChart data={stats.data.map(r=>({...r,label:r.title+' · '+r.cinema}))}><XAxis dataKey="label" hide/><YAxis/><Tooltip formatter={v=>money(v)}/><Bar dataKey="revenue" name="Doanh thu" fill="#f97316"/></BarChart></ResponsiveContainer></div>
        <div className="table-wrap"><table><thead><tr><th>Phim</th><th>Rạp</th><th>Suất</th><th>Đơn</th><th>Vé</th><th>Ghế</th><th>Lấp đầy</th><th>Doanh thu</th></tr></thead>
        <tbody>{stats.data.map(s=><tr key={s.movie_id+s.cinema_id}><td>{s.title}</td><td>{s.cinema}</td><td>{s.showtimes}</td><td>{s.bookings}</td><td>{s.tickets}</td><td>{s.capacity}</td><td>{displayPercent(s.occupancyRate)}</td><td>{money(s.revenue)}</td></tr>)}</tbody></table></div></>:<p>Không có suất chiếu phù hợp.</p>}
    </>}
  </Card></>;
}

// Read every unfiltered page to calculate totals for the entire selected show.
async function fetchAudienceSummary(showId){
  const pageSize=100;
  const path='/operations/showtimes/'+encodeURIComponent(showId)+'/audience?';
  const first=await api(path+queryString({page:1,pageSize}));
  const records=new Map(first.items.map(item=>[item.code,item]));
  const pages=Math.ceil(first.total/pageSize);
  for(let page=2;page<=pages;page++){
    const result=await api(path+queryString({page,pageSize}));
    for(const item of result.items)records.set(item.code,item);
  }
  const totals={bookings:records.size,tickets:0,checkedIn:0};
  for(const item of records.values()){
    totals.tickets+=item.tickets;
    if(item.checkedInAt)totals.checkedIn+=item.tickets;
  }
  return totals;
}

function AudienceSummary({summary}){
  if(summary.isPending)return <p role="status">Đang tải thống kê soát vé…</p>;
  if(summary.error)return <p className="error" role="alert">Không thể tải thống kê soát vé. {summary.error.message||String(summary.error)}</p>;
  if(!summary.data)return null;
  const {bookings,tickets,checkedIn}=summary.data;
  const remaining=tickets-checkedIn;
  const percent=tickets?checkedIn/tickets*100:0;
  return <div className="d-audience-summary">
    <div className="d-audience-metrics">
      <div><span>Đơn xác nhận</span><strong>{bookings}</strong></div>
      <div><span>Tổng số vé</span><strong>{tickets}</strong></div>
      <div><span>Vé đã soát</span><strong className="d-count-checked">{checkedIn}</strong></div>
      <div><span>Vé chưa soát</span><strong className="d-count-pending">{remaining}</strong></div>
    </div>
    <div className="d-progress-heading">
      <span>Tiến độ soát vé</span>
      <strong>{displayPercent(percent)}</strong>
    </div>
    <progress className="d-checkin-progress" aria-label="Tiến độ soát vé" max={100} value={percent}/>
  </div>;
}

// Show each result next to the action that triggered it.
function ActionFeedback({feedback,section,target}){
  if(!feedback||feedback.section!==section||feedback.target!==target)return null;
  const failed=feedback.kind==='error';
  return <p className={'d-feedback '+(failed?'d-feedback-error':'d-feedback-success')}
    role={failed?'alert':'status'}>{feedback.text}</p>;
}

export function OperationsD({user}){
  const [code,setCode]=useState(''),[feedback,setFeedback]=useState(null),
    [busy,setBusy]=useState(false),[showId,setShowId]=useState(''),[page,setPage]=useState(1),
    [search,setSearch]=useState(''),[q,setQ]=useState('');
  const queryClient=useQueryClient();
  const manager=['admin','manager'].includes(user.role);
  const audienceShows=useQuery({queryKey:['audience-shows',user.id],queryFn:()=>api('/operations/audience/showtimes')});
  const audience=useQuery({queryKey:['audience',user.id,showId,page,q],queryFn:()=>api('/operations/showtimes/'+showId+'/audience?'+queryString({page,pageSize:10,q})),enabled:!!showId});
  const summary=useQuery({queryKey:['audience-summary',user.id,showId],queryFn:()=>fetchAudienceSummary(showId),enabled:!!showId});
  const shows=useQuery({queryKey:['operations',user.id],queryFn:()=>api('/operations/showtimes'),enabled:manager});
  async function checkin(value,section='manual'){
    const target=section==='audience'?value:undefined;
    const normalized=value.trim().toUpperCase();
    setBusy(true);setFeedback(null);
    try{
      await api('/tickets/'+encodeURIComponent(normalized)+'/check-in',{method:'POST'});
      setFeedback({section,target,kind:'success',text:'Check-in thành công'});
      // Invalidate all cached audience pages and summaries, including check-in by QR.
      await Promise.all([
        queryClient.invalidateQueries({queryKey:['audience',user.id]}),
        queryClient.invalidateQueries({queryKey:['audience-summary',user.id]})
      ]);
    }catch(e){
      setFeedback({section,target,kind:'error',text:e?.message||String(e)});
    }finally{setBusy(false);}
  }
  async function updateShow(s){
    setBusy(true);setFeedback(null);
    try{
      await api('/showtimes/'+s.id+'/status',{method:'PATCH',body:{status:{draft:'on_sale',on_sale:'started',started:'completed'}[s.status]}});
      setFeedback({section:'showtimes',target:s.id,kind:'success',text:'Đã cập nhật suất chiếu'});
      await Promise.all([shows.refetch(),audienceShows.refetch()]);
    }catch(e){
      setFeedback({section:'showtimes',target:s.id,kind:'error',text:e?.message||String(e)});
    }finally{setBusy(false);}
  }
  return <><h1>Vận hành rạp</h1>
    <Card><h2>Soát vé</h2><form onSubmit={e=>{e.preventDefault();checkin(code);}}>
      <Field label="Mã đặt chỗ / nội dung QR"><input value={code} onChange={e=>setCode(e.target.value)} required pattern="[A-Fa-f0-9]{16}" maxLength={16}/></Field><Button disabled={busy}>Check-in</Button>
    </form>
    <ActionFeedback feedback={feedback} section="manual"/>
    <p className="d-muted">Nhập mã 16 ký tự hoặc dùng thiết bị đọc QR. Check-in từ 30 phút trước suất chiếu đến khi kết thúc.</p></Card>
    <h2>Danh sách khán giả</h2><Card>
      <ErrorText error={audienceShows.error||audience.error}/>
      <Field label="Suất chiếu"><select value={showId} onChange={e=>{setShowId(e.target.value);setPage(1);setQ('');setSearch('');setFeedback(previous=>previous?.section==='audience'?null:previous);}}><option value="">Chọn suất chiếu</option>{(audienceShows.data||[]).map(s=><option value={s.id} key={s.id}>{s.title} · {dateTime(s.starts_at)} · {s.cinema} / {s.room}</option>)}</select></Field>
      {showId&&<>
        <AudienceSummary summary={summary}/>
        <form className="d-audience-search" onSubmit={e=>{e.preventDefault();setQ(search.trim());setPage(1);}}>
          <Field label="Tìm tên hoặc mã"><input value={search} placeholder="Nhập tên hoặc mã đặt chỗ" maxLength={100} onChange={e=>setSearch(e.target.value)}/></Field>
          <Button>Tìm</Button>
        </form>
        {audience.isPending?<p role="status">Đang tải danh sách…</p>:audience.data&&<>
          {q&&<p>{audience.data.total} đơn phù hợp với tìm kiếm.</p>}
          <div className="table-wrap"><table><thead><tr><th>Mã đặt chỗ</th><th>Khách</th><th>Ghế</th><th>Vé</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>{audience.data.items.map(a=><tr key={a.code}><td>{a.code}</td><td>{a.name}</td><td>{a.seats.join(', ')}</td><td>{a.tickets}</td><td>
            <span className={'d-ticket-status '+(a.checkedInAt?'d-ticket-checked':'d-ticket-pending')}>{a.checkedInAt?'Đã soát':'Chưa soát'}</span>
            {a.checkedInAt&&<small className="d-checkin-time">{dateTime(a.checkedInAt)}</small>}
          </td><td>
            <Button type="button" className={'d-checkin-action'+(a.checkedInAt?' d-checkin-complete':'')} disabled={busy||!!a.checkedInAt} onClick={()=>checkin(a.code,'audience')}>{a.checkedInAt?'Đã check-in':'Check-in'}</Button>
            <ActionFeedback feedback={feedback} section="audience" target={a.code}/>
          </td></tr>)}</tbody></table></div>
          {!audience.data.items.length&&<p>Chưa có vé xác nhận phù hợp.</p>}
          <div className="d-actions"><Button className="secondary" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Trang trước</Button><span>Trang {page}/{Math.max(1,Math.ceil(audience.data.total/10))}</span><Button className="secondary" disabled={page*10>=audience.data.total} onClick={()=>setPage(p=>p+1)}>Trang sau</Button></div>
        </>}
      </>}
    </Card>
    {manager&&<>
      <Dashboard user={user}/>
      <h2>Suất chiếu</h2>
      <ErrorText error={shows.error}/>
      <Card><div className="table-wrap"><table><thead><tr><th>Phim</th><th>Giờ</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{shows.data?.map(s=><tr key={s.id}><td>{s.title}</td><td>{dateTime(s.starts_at)}</td><td>{showStatus[s.status]||s.status}</td><td>{s.status!=='completed'&&<Button disabled={busy} onClick={()=>updateShow(s)}>Chuyển trạng thái</Button>}<ActionFeedback feedback={feedback} section="showtimes" target={s.id}/></td></tr>)}</tbody></table></div></Card>
    </>}
  </>;
}
