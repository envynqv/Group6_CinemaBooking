import React,{useState} from 'react';
import {useParams,Link} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {money,dateTime} from '@cinema/shared';
import {api} from './api';
import {Button,Card,Field,ErrorText} from './ui';
import './operations-d.css';

const labels={pending_payment:'Chờ thanh toán',confirmed:'Đã xác nhận',expired:'Hết hạn',cancelled:'Đã hủy / hoàn tiền giả lập'};
export function Payment(){
  const {id}=useParams();
  const booking=useQuery({queryKey:['booking',id],queryFn:()=>api('/bookings/'+id),refetchInterval:4000});
  const [error,setError]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  async function act(path,body){
    setBusy(true);setError(null);setNotice('');
    try{
      const result=await api('/bookings/'+id+'/'+path,{method:'POST',body});
      if(path==='pay'){
        if(result.status==='confirmed')setNotice('');
        else if(result.paymentStatus==='failed')setNotice('Thanh toán thất bại. Bạn có thể thử lại trước khi hết hạn.');
        else if(result.paymentStatus==='voided')setNotice('Thanh toán không được xác nhận vì lượt giữ ghế không hợp lệ.');
        else setNotice('Đang đối soát thanh toán; hệ thống sẽ tự cập nhật trạng thái.');
      }else if(result.status!=='cancelled'){
        setNotice(result.refundStatus==='paid'?'Không thể hủy vé theo chính sách hiện tại.':'Đang xử lý hoàn tiền; hệ thống sẽ tự cập nhật trạng thái.');
      }
      await booking.refetch();
    }catch(e){setError(e);await booking.refetch();}
    finally{setBusy(false);}
  }
  const b=booking.data;
  return <><h1>Thanh toán</h1><ErrorText error={booking.error||error}/>
    {!b&&booking.isPending&&<p role="status">Đang tải đặt chỗ…</p>}
    {b&&<Card className="narrow">
      <p>Mã đặt chỗ: <strong>{b.code}</strong></p>
      <p>Trạng thái: <strong>{labels[b.status]||b.status}</strong></p>
      {b.showtimeStartsAt&&<p>Suất chiếu: {dateTime(b.showtimeStartsAt)}</p>}
      {b.items.map(i=><div className="total" key={i.kind+i.id}><span>{i.name} × {i.quantity}</span><span>{money(i.price*i.quantity)}</span></div>)}
      <div className="total"><b>Tổng tiền</b><strong>{money(b.amount)}</strong></div>
      {notice&&['pending_payment','confirmed'].includes(b.status)&&<p role="status">{notice}</p>}
      {b.status==='pending_payment'&&<>
        <p>Thanh toán giả lập, không thu tiền thật.</p><p>Hết hạn: {dateTime(b.expiresAt)}</p>
        <div className="d-actions"><Button disabled={busy} onClick={()=>act('pay',{outcome:'success'})}>Mô phỏng thành công</Button>
          <Button className="secondary" disabled={busy} onClick={()=>act('pay',{outcome:'failure'})}>Mô phỏng thất bại</Button></div>
      </>}
      {b.status==='confirmed'&&<>
        <p className="success" role="status">Đặt vé thành công. Vé QR sẽ được gửi qua email.</p>
        <Link to={'/lookup?code='+b.code}>Tra cứu vé</Link>
        {b.canCancel?<p><Button className="secondary" disabled={busy} onClick={()=>confirm('Xác nhận hủy vé và hoàn tiền giả lập?')&&act('cancel')}>Hủy vé</Button></p>
        :<p>Không thể hủy vé sau khi đã check-in hoặc còn dưới 2 giờ trước suất chiếu.</p>}
      </>}
      {b.status==='expired'&&<><p>Đã hết thời gian thanh toán. Ghế được trả lại hệ thống.</p><Link to="/">Chọn suất chiếu khác</Link></>}
      {b.status==='cancelled'&&<p className="success" role="status">Đặt chỗ đã hủy. Hoàn tiền giả lập: {money(b.amount)}.</p>}
    </Card>}
  </>;
}

export function Lookup(){
  const [code,setCode]=useState(new URLSearchParams(location.search).get('code')||''),
    [result,setResult]=useState(null),[error,setError]=useState(null),[cancelEmail,setCancelEmail]=useState(''),
    [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  async function lookup(e){
    e.preventDefault();setError(null);setResult(null);setNotice('');setBusy(true);
    try{setResult(await api('/tickets/'+encodeURIComponent(code.trim().toUpperCase())));}
    catch(e){setError(e);}finally{setBusy(false);}
  }
  async function cancel(e){
    e.preventDefault();if(!confirm('Xác nhận hủy vé khách vãng lai?'))return;
    setBusy(true);setError(null);setNotice('');
    try{
      const r=await api('/tickets/'+result.code+'/cancel',{method:'POST',body:{email:cancelEmail}});
      setResult(await api('/tickets/'+result.code));
      if(r.status!=='cancelled')setNotice('Yêu cầu chưa hoàn tất. Hãy tra cứu lại để kiểm tra trạng thái.');
      else setNotice('Đã hủy vé và hoàn tiền giả lập.');
    }catch(e){setError(e);}finally{setBusy(false);}
  }
  return <Card className="narrow"><h1>Tra cứu vé</h1>
    <form onSubmit={lookup}><Field label="Mã đặt chỗ"><input required value={code} onChange={e=>setCode(e.target.value)} maxLength={16} pattern="[A-Fa-f0-9]{16}"/></Field><Button disabled={busy}>Tra cứu</Button></form>
    <ErrorText error={error}/>{notice&&<p role="status">{notice}</p>}
    {result&&<div><h3>{result.code}</h3><p>Trạng thái: {labels[result.status]||result.status}</p>
      {result.showtimeStartsAt&&<p>Suất chiếu: {dateTime(result.showtimeStartsAt)}</p>}
      {result.items.map(i=><div className="total" key={i.kind+i.id}><span>{i.name} × {i.quantity}</span><span>{money(i.price*i.quantity)}</span></div>)}
      <p><strong>{money(result.amount)}</strong></p><p>{result.checkedIn?'Đã soát vé':'Chưa soát vé'}</p>
      {result.canCancelGuest&&<form onSubmit={cancel}><Field label="Email đặt vé (khách vãng lai)"><input type="email" required value={cancelEmail} onChange={e=>setCancelEmail(e.target.value)}/></Field><Button className="secondary" disabled={busy}>Hủy vé khách vãng lai</Button></form>}
    </div>}
  </Card>;
}
