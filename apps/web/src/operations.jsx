import React,{useState} from 'react';import {useQuery,useQueryClient} from '@tanstack/react-query';import {useAuth} from './context';import {api} from './api';import {Card,Button,Field,ErrorText} from './ui';import {dateTime,money} from '@cinema/shared';import {RoomEditor} from './components/RoomEditor';import {OperationsD} from './operations-d';import './admin.css';
export function Operations(){const {user}=useAuth();return <><OperationsD user={user}/>{user.role==='admin'&&<><Admin/><ShowtimeAdmin/><PricingAdmin/></>}</>}
const adminResources={movies:'Phim',genres:'Thể loại',cinemas:'Cụm rạp',rooms:'Phòng',combos:'Combo'};
function emptyAdminForm(table){if(table==='movies')return {title:'',description:'',genre_id:'',duration:'',poster:''};if(table==='genres')return {name:''};if(table==='cinemas')return {name:'',address:''};if(table==='rooms')return {cinema_id:'',name:''};return {name:'',price:''};}
function validateAdminForm(table,form){const errors={};const text=(key,label,max,required=true)=>{const value=(form[key]||'').trim();if(required&&!value)errors[key]=`${label} là bắt buộc`;else if((form[key]||'').length>max)errors[key]=`${label} không được vượt quá ${max} ký tự`};if(table==='movies'){text('title','Tên phim',200);text('description','Mô tả',4000,false);text('poster','URL poster',500,false);const duration=Number(form.duration);if(!form.duration||!Number.isInteger(duration)||duration<1||duration>600)errors.duration='Thời lượng phải là số nguyên từ 1 đến 600 phút'}if(table==='genres')text('name','Tên thể loại',200);if(table==='cinemas'){text('name','Tên cụm rạp',200);text('address','Địa chỉ',200)}if(table==='rooms'){text('name','Tên phòng',200);if(!form.cinema_id)errors.cinema_id='Vui lòng chọn cụm rạp'}if(table==='combos'){text('name','Tên combo',200);const price=Number(form.price);if(form.price===''||!Number.isInteger(price)||price<0)errors.price='Giá phải là số nguyên từ 0 trở lên'}return errors;}
function Admin(){const queryClient=useQueryClient();const [table,setTable]=useState('movies'),[form,setForm]=useState(()=>emptyAdminForm('movies')),[editingId,setEditingId]=useState(null),[validationErrors,setValidationErrors]=useState({}),[error,setError]=useState(null),[message,setMessage]=useState(''),[saving,setSaving]=useState(false),[seatRoom,setSeatRoom]=useState(null);const data=useQuery({queryKey:['admin',table],queryFn:()=>api('/'+table+'?pageSize=100')});const genresQuery=useQuery({queryKey:['admin','genres'],queryFn:()=>api('/genres?pageSize=100'),enabled:table==='movies'});const cinemasQuery=useQuery({queryKey:['admin','cinemas'],queryFn:()=>api('/cinemas?pageSize=100'),enabled:table==='rooms'});const rows=Array.isArray(data.data)?data.data:data.data?.items||[];const genres=Array.isArray(genresQuery.data)?genresQuery.data:genresQuery.data?.items||[];const cinemas=Array.isArray(cinemasQuery.data)?cinemasQuery.data:cinemasQuery.data?.items||[];const genreNames=new Map(genres.map(row=>[row.id,row.name]));const cinemaNames=new Map(cinemas.map(row=>[row.id,row.name]));function changeTable(next){setTable(next);setForm(emptyAdminForm(next));setEditingId(null);setValidationErrors({});setError(null);setMessage('');setSeatRoom(null)}function changeField(e){const {name,value}=e.target;setForm(current=>({...current,[name]:value}));setValidationErrors(current=>({...current,[name]:undefined}));setError(null);setMessage('')}function edit(row){setEditingId(row.id);setValidationErrors({});setError(null);setMessage('');if(table==='movies')setForm({title:row.title||'',description:row.description||'',genre_id:row.genre_id||'',duration:String(row.duration??''),poster:row.poster||''});else if(table==='cinemas')setForm({name:row.name||'',address:row.address||''});else if(table==='rooms')setForm({cinema_id:row.cinema_id||'',name:row.name||''});else if(table==='combos')setForm({name:row.name||'',price:String(row.price??'')});else setForm({name:row.name||''});}async function save(e){e.preventDefault();setError(null);setMessage('');const validation=validateAdminForm(table,form);setValidationErrors(validation);if(Object.keys(validation).length)return;const payload=table==='movies'?{title:form.title.trim(),description:form.description.trim(),genre_id:form.genre_id||null,duration:Number(form.duration),poster:form.poster.trim()}:table==='cinemas'?{name:form.name.trim(),address:form.address.trim()}:table==='rooms'?{cinema_id:form.cinema_id,name:form.name.trim()}:table==='combos'?{name:form.name.trim(),price:Number(form.price)}:{name:form.name.trim()};const wasEditing=Boolean(editingId);setSaving(true);try{await api(wasEditing?`/${table}/${editingId}`:`/${table}`,{method:wasEditing?'PATCH':'POST',body:payload});setEditingId(null);setForm(emptyAdminForm(table));setValidationErrors({});setMessage(`${wasEditing?'Đã cập nhật':'Đã thêm'} ${adminResources[table].toLowerCase()} thành công`);await data.refetch();if(table==='movies'||table==='rooms')await queryClient.invalidateQueries({queryKey:['showtime-admin',table]})}catch(err){setError(err)}finally{setSaving(false)}}async function remove(row){if(!window.confirm(`Xóa ${adminResources[table].toLowerCase()} "${row.title||row.name}"?`))return;setError(null);setMessage('');setSaving(true);try{await api(`/${table}/${row.id}`,{method:'DELETE'});if(editingId===row.id){setEditingId(null);setForm(emptyAdminForm(table))}if(table==='rooms'&&seatRoom?.id===row.id)setSeatRoom(null);setMessage(`Đã xóa ${adminResources[table].toLowerCase()} thành công`);await data.refetch();if(table==='movies'||table==='rooms')await queryClient.invalidateQueries({queryKey:['showtime-admin',table]})}catch(err){setError(err)}finally{setSaving(false)}}function cancelEdit(){setEditingId(null);setForm(emptyAdminForm(table));setValidationErrors({});setError(null);setMessage('')}return <section className="admin-management"><h2>Quản lý danh mục</h2><Field label="Loại danh mục"><select value={table} onChange={e=>changeTable(e.target.value)}>{Object.entries(adminResources).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><div className="admin-layout"><Card><h3>{editingId?'Cập nhật':'Thêm'} {adminResources[table].toLowerCase()}</h3><form onSubmit={save} noValidate>{table==='movies'?<><Field label="Tên phim" error={validationErrors.title}><input name="title" value={form.title} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.title)}/></Field><Field label="Mô tả" error={validationErrors.description}><textarea name="description" rows={4} value={form.description} onChange={changeField} maxLength={4000} aria-invalid={Boolean(validationErrors.description)}/></Field><Field label="Thể loại"><select name="genre_id" value={form.genre_id} onChange={changeField}><option value="">Không chọn</option>{genres.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></Field><Field label="Thời lượng (phút)" error={validationErrors.duration}><input type="number" name="duration" value={form.duration} onChange={changeField} min="1" max="600" step="1" required aria-invalid={Boolean(validationErrors.duration)}/></Field><Field label="URL poster" error={validationErrors.poster}><input name="poster" value={form.poster} onChange={changeField} maxLength={500} aria-invalid={Boolean(validationErrors.poster)}/></Field></>:table==='genres'?<Field label="Tên thể loại" error={validationErrors.name}><input name="name" value={form.name} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.name)}/></Field>:table==='cinemas'?<><Field label="Tên cụm rạp" error={validationErrors.name}><input name="name" value={form.name} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.name)}/></Field><Field label="Địa chỉ" error={validationErrors.address}><input name="address" value={form.address} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.address)}/></Field></>:table==='rooms'?<><Field label="Cụm rạp" error={validationErrors.cinema_id}><select name="cinema_id" value={form.cinema_id} onChange={changeField} required><option value="">Chọn cụm rạp</option>{cinemas.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></Field><Field label="Tên phòng" error={validationErrors.name}><input name="name" value={form.name} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.name)}/></Field></>:<><Field label="Tên combo" error={validationErrors.name}><input name="name" value={form.name} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.name)}/></Field><Field label="Giá (VND)" error={validationErrors.price}><input type="number" name="price" value={form.price} onChange={changeField} min="0" step="1" required aria-invalid={Boolean(validationErrors.price)}/></Field></>}<div className="admin-form-actions"><Button type="submit" disabled={saving}>{saving?'Đang lưu…':editingId?'Cập nhật':'Thêm mới'}</Button>{editingId&&<Button type="button" className="secondary" onClick={cancelEdit} disabled={saving}>Hủy sửa</Button>}</div></form></Card><Card><div className="admin-list-heading"><h3>Danh sách {adminResources[table].toLowerCase()}</h3><span>{rows.length} mục</span></div><ErrorText error={error}/><ErrorText error={data.error}/>{table==='movies'&&<ErrorText error={genresQuery.error}/>}{table==='rooms'&&<ErrorText error={cinemasQuery.error}/>}{message&&<p role="status" className="success">{message}</p>}{data.isLoading?<p>Đang tải danh sách…</p>:rows.length===0?<p>Chưa có dữ liệu.</p>:<div className="table-wrap"><table><thead><tr>{table==='movies'?<><th>Phim</th><th>Thể loại</th><th>Thời lượng</th></>:table==='cinemas'?<><th>Cụm rạp</th><th>Địa chỉ</th></>:table==='rooms'?<><th>Phòng</th><th>Cụm rạp</th></>:table==='combos'?<><th>Combo</th><th>Giá</th></>:<th>Thể loại</th>}<th>Thao tác</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}>{table==='movies'?<><td>{row.title}</td><td>{genreNames.get(row.genre_id)||'—'}</td><td>{row.duration} phút</td></>:table==='cinemas'?<><td>{row.name}</td><td>{row.address}</td></>:table==='rooms'?<><td>{row.name}</td><td>{cinemaNames.get(row.cinema_id)||'—'}</td></>:table==='combos'?<><td>{row.name}</td><td>{money(Number(row.price))}</td></>:<td>{row.name}</td>}<td><div className="admin-row-actions"><Button type="button" className="secondary" onClick={()=>edit(row)} disabled={saving}>Sửa</Button>{table==='rooms'&&<Button type="button" className="secondary" onClick={()=>setSeatRoom(row)}>Sơ đồ ghế</Button>}<Button type="button" className="secondary admin-delete" onClick={()=>remove(row)} disabled={saving}>Xóa</Button></div></td></tr>)}</tbody></table></div>}</Card></div>{table==='rooms'&&seatRoom&&<RoomEditor key={seatRoom.id} room={seatRoom} onClose={()=>setSeatRoom(null)}/>}</section>}

const emptyShowtimeForm={movie_id:'',cinema_id:'',room_id:'',format:'2D',starts_at:'',ends_at:'',base_price:''};
const showtimeStatus={draft:'Nháp',on_sale:'Mở bán','started':'Đang chiếu',completed:'Hoàn thành'};
function localDateTime(value){const date=new Date(value),pad=part=>String(part).padStart(2,'0');return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`}
function suggestedEnd(start,movie){if(!start||!movie)return '';const end=new Date(start);end.setMinutes(end.getMinutes()+Number(movie.duration));return localDateTime(end)}
function validateShowtimeForm(form){
  const errors={};
  if(!form.movie_id)errors.movie_id='Vui lòng chọn phim';
  if(!form.cinema_id)errors.cinema_id='Vui lòng chọn cụm rạp';
  if(!form.room_id)errors.room_id='Vui lòng chọn phòng';
  if(!['2D','3D','IMAX'].includes(form.format))errors.format='Vui lòng chọn định dạng';
  const start=new Date(form.starts_at),end=new Date(form.ends_at);
  if(!form.starts_at||!Number.isFinite(+start))errors.starts_at='Vui lòng chọn giờ bắt đầu';
  else if(+start<=Date.now())errors.starts_at='Suất chiếu phải ở tương lai';
  if(!form.ends_at||!Number.isFinite(+end))errors.ends_at='Vui lòng chọn giờ kết thúc';
  else if(Number.isFinite(+start)&&+end<=+start)errors.ends_at='Giờ kết thúc phải sau giờ bắt đầu';
  const price=Number(form.base_price);
  if(form.base_price===''||!Number.isInteger(price)||price<0)errors.base_price='Giá phải là số nguyên từ 0 trở lên';
  return errors;
}
function ShowtimeAdmin(){
  const [form,setForm]=useState(emptyShowtimeForm),[editingId,setEditingId]=useState(null),
    [validationErrors,setValidationErrors]=useState({}),[error,setError]=useState(null),
    [message,setMessage]=useState(''),[saving,setSaving]=useState(false);
  const moviesQuery=useQuery({queryKey:['showtime-admin','movies'],queryFn:()=>api('/movies?pageSize=100')});
  const cinemasQuery=useQuery({queryKey:['showtime-admin','cinemas'],queryFn:()=>api('/cinemas?pageSize=100')});
  const roomsQuery=useQuery({queryKey:['showtime-admin','rooms'],queryFn:()=>api('/rooms?pageSize=100')});
  const showsQuery=useQuery({queryKey:['showtime-admin','shows'],queryFn:()=>api('/operations/showtimes')});
  const movies=moviesQuery.data?.items||[],cinemas=cinemasQuery.data||[],rooms=roomsQuery.data||[];
  const availableRooms=rooms.filter(room=>room.cinema_id===form.cinema_id);
  function reset(){setForm(emptyShowtimeForm);setEditingId(null);setValidationErrors({})}
  function changeField(event){
    const {name,value}=event.target;
    setForm(current=>{
      if(name==='cinema_id')return {...current,cinema_id:value,room_id:''};
      if(name==='movie_id')return {...current,movie_id:value,ends_at:suggestedEnd(current.starts_at,movies.find(movie=>movie.id===value))||current.ends_at};
      if(name==='starts_at')return {...current,starts_at:value,ends_at:suggestedEnd(value,movies.find(movie=>movie.id===current.movie_id))||current.ends_at};
      return {...current,[name]:value};
    });
    setValidationErrors(current=>({...current,[name]:undefined}));setError(null);setMessage('');
  }
  function edit(show){
    setEditingId(show.id);setValidationErrors({});setError(null);setMessage('');
    setForm({movie_id:show.movie_id,cinema_id:show.cinema_id,room_id:show.room_id,format:show.format,
      starts_at:localDateTime(show.starts_at),ends_at:localDateTime(show.ends_at),base_price:String(show.base_price)});
  }
  async function save(event){
    event.preventDefault();setError(null);setMessage('');
    const validation=validateShowtimeForm(form);setValidationErrors(validation);
    if(Object.keys(validation).length)return;
    const wasEditing=Boolean(editingId);
    const payload={movie_id:form.movie_id,room_id:form.room_id,format:form.format,
      starts_at:new Date(form.starts_at).toISOString(),ends_at:new Date(form.ends_at).toISOString(),
      base_price:Number(form.base_price)};
    setSaving(true);
    try{
      await api(wasEditing?`/showtimes/${editingId}`:'/showtimes',{method:wasEditing?'PATCH':'POST',body:payload});
      reset();setMessage(`${wasEditing?'Đã cập nhật':'Đã tạo'} suất chiếu thành công`);
      await showsQuery.refetch();
    }catch(err){setError(err)}finally{setSaving(false)}
  }
  async function remove(show){
    if(!window.confirm(`Xóa suất chiếu "${show.title}" vào ${dateTime(show.starts_at)}?`))return;
    setSaving(true);setError(null);setMessage('');
    try{
      await api(`/showtimes/${show.id}`,{method:'DELETE'});
      if(editingId===show.id)reset();
      setMessage('Đã xóa suất chiếu');await showsQuery.refetch();
    }catch(err){setError(err)}finally{setSaving(false)}
  }
  return <section className="admin-management showtime-admin">
    <h2>Quản lý suất chiếu</h2>
    <div className="admin-layout">
      <Card><h3>{editingId?'Cập nhật':'Tạo'} suất chiếu</h3>
        <form onSubmit={save} noValidate>
          <Field label="Phim" error={validationErrors.movie_id}><select name="movie_id" value={form.movie_id} onChange={changeField} required aria-invalid={Boolean(validationErrors.movie_id)}><option value="">Chọn phim</option>{movies.map(movie=><option key={movie.id} value={movie.id}>{movie.title} ({movie.duration} phút)</option>)}</select></Field>
          <Field label="Cụm rạp" error={validationErrors.cinema_id}><select name="cinema_id" value={form.cinema_id} onChange={changeField} required aria-invalid={Boolean(validationErrors.cinema_id)}><option value="">Chọn cụm rạp</option>{cinemas.map(cinema=><option key={cinema.id} value={cinema.id}>{cinema.name}</option>)}</select></Field>
          <Field label="Phòng" error={validationErrors.room_id}><select name="room_id" value={form.room_id} onChange={changeField} required disabled={!form.cinema_id} aria-invalid={Boolean(validationErrors.room_id)}><option value="">Chọn phòng</option>{availableRooms.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select></Field>
          <Field label="Định dạng" error={validationErrors.format}><select name="format" value={form.format} onChange={changeField}><option value="2D">2D</option><option value="3D">3D</option><option value="IMAX">IMAX</option></select></Field>
          <Field label="Giờ bắt đầu" error={validationErrors.starts_at}><input type="datetime-local" name="starts_at" value={form.starts_at} onChange={changeField} required aria-invalid={Boolean(validationErrors.starts_at)}/></Field>
          <Field label="Giờ kết thúc" error={validationErrors.ends_at}><input type="datetime-local" name="ends_at" value={form.ends_at} onChange={changeField} required aria-invalid={Boolean(validationErrors.ends_at)}/></Field>
          <Field label="Giá cơ bản (VND)" error={validationErrors.base_price}><input type="number" name="base_price" value={form.base_price} onChange={changeField} min="0" step="1" required aria-invalid={Boolean(validationErrors.base_price)}/></Field>
          <ErrorText error={error}/>
          <div className="admin-form-actions"><Button type="submit" disabled={saving}>{saving?'Đang lưu…':editingId?'Cập nhật':'Tạo suất chiếu'}</Button>{editingId&&<Button type="button" className="secondary" onClick={reset} disabled={saving}>Hủy sửa</Button>}</div>
        </form>
      </Card>
      <Card><div className="admin-list-heading"><h3>Danh sách suất chiếu</h3><span>{showsQuery.data?.length||0} suất</span></div>
        <ErrorText error={showsQuery.error||moviesQuery.error||cinemasQuery.error||roomsQuery.error}/>
        {message&&<p role="status" className="success">{message}</p>}
        {showsQuery.isPending?<p>Đang tải suất chiếu…</p>:showsQuery.data?.length?
          <div className="table-wrap"><table><thead><tr><th>Phim</th><th>Cụm rạp / Phòng</th><th>Thời gian</th><th>Định dạng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{showsQuery.data.map(show=><tr key={show.id}><td>{show.title}</td><td>{show.cinema} / {show.room}</td><td>{dateTime(show.starts_at)} – {dateTime(show.ends_at)}</td><td>{show.format}</td><td>{showtimeStatus[show.status]||show.status}</td><td><div className="admin-row-actions">{show.status==='draft'&&<Button type="button" className="secondary" onClick={()=>edit(show)} disabled={saving}>Sửa</Button>}{['draft','on_sale'].includes(show.status)&&<Button type="button" className="secondary admin-delete" onClick={()=>remove(show)} disabled={saving}>Xóa</Button>}</div></td></tr>)}</tbody>
          </table></div>:<p>Chưa có suất chiếu.</p>}
      </Card>
    </div>
  </section>;
}

const pricingCategories={seat:'Ghế',format:'Định dạng',time:'Khung giờ'};
const emptyPricingRule={code:'',category:'seat',label:'',amount:'',from_hour:'',to_hour:''};
function PricingAdmin(){
  const [form,setForm]=useState(emptyPricingRule),[editingId,setEditingId]=useState(null),
    [validationErrors,setValidationErrors]=useState({}),[error,setError]=useState(null),
    [message,setMessage]=useState(''),[saving,setSaving]=useState(false);
  const query=useQuery({queryKey:['admin','pricing-rules'],queryFn:()=>api('/pricing-rules')});
  const rows=query.data||[];
  function reset(){setForm(emptyPricingRule);setEditingId(null);setValidationErrors({})}
  function changeField(event){
    const {name,value}=event.target;
    setForm(current=>({...current,[name]:value}));
    setValidationErrors(current=>({...current,[name]:undefined}));
    setError(null);setMessage('');
  }
  function edit(row){
    setEditingId(row.id);setValidationErrors({});setError(null);setMessage('');
    setForm({code:row.code,category:row.category,label:row.label,amount:String(row.amount),
      from_hour:row.from_hour===null?'':String(row.from_hour),
      to_hour:row.to_hour===null?'':String(row.to_hour),enabled:row.enabled});
  }
  async function save(event){
    event.preventDefault();setError(null);setMessage('');
    const errors={};
    if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(form.code.trim()))errors.code='Mã chỉ gồm chữ thường, số và dấu gạch ngang';
    if(!form.label.trim())errors.label='Tên cấu hình là bắt buộc';
    else if(form.label.trim().length>200)errors.label='Tên cấu hình không được vượt quá 200 ký tự';
    const amount=Number(form.amount);
    if(form.amount===''||!Number.isInteger(amount)||!Number.isFinite(amount)||amount<0||amount>2147483647)
      errors.amount='Giá phải là số nguyên từ 0 trở lên';
    let from_hour=null,to_hour=null;
    if(form.category==='time'){
      from_hour=Number(form.from_hour);to_hour=Number(form.to_hour);
      if(form.from_hour===''||!Number.isInteger(from_hour)||from_hour<0||from_hour>23)
        errors.from_hour='Giờ bắt đầu phải từ 0 đến 23';
      if(form.to_hour===''||!Number.isInteger(to_hour)||to_hour<0||to_hour>24)
        errors.to_hour='Giờ kết thúc phải từ 0 đến 24';
      if(!errors.from_hour&&!errors.to_hour&&from_hour===to_hour)
        errors.to_hour='Giờ kết thúc phải khác giờ bắt đầu';
    }
    setValidationErrors(errors);
    if(Object.keys(errors).length)return;
    const payload={code:form.code.trim(),category:form.category,label:form.label.trim(),amount,
      enabled:form.enabled??true,from_hour,to_hour};
    setSaving(true);
    try{
      await api(editingId?`/pricing-rules/${editingId}`:'/pricing-rules',
        {method:editingId?'PATCH':'POST',body:payload});
      const wasEditing=Boolean(editingId);
      reset();setMessage(`${wasEditing?'Đã cập nhật':'Đã thêm'} cấu hình giá thành công`);
      await query.refetch();
    }catch(err){setError(err)}finally{setSaving(false)}
  }
  async function toggle(row){
    setSaving(true);setError(null);setMessage('');
    try{
      await api(`/pricing-rules/${row.id}`,{method:'PATCH',body:{enabled:!row.enabled}});
      setMessage(`Đã ${row.enabled?'tắt':'bật'} cấu hình "${row.label}"`);
      await query.refetch();
    }catch(err){setError(err)}finally{setSaving(false)}
  }
  async function remove(row){
    if(!window.confirm(`Xóa cấu hình giá "${row.label}"?`))return;
    setSaving(true);setError(null);setMessage('');
    try{
      await api(`/pricing-rules/${row.id}`,{method:'DELETE'});
      if(editingId===row.id)reset();
      setMessage(`Đã xóa cấu hình "${row.label}"`);
      await query.refetch();
    }catch(err){setError(err)}finally{setSaving(false)}
  }
  return <section className="admin-management pricing-admin">
    <h2>Quản lý bảng giá phụ trội</h2>
    <div className="admin-layout">
      <Card><h3>{editingId?'Cập nhật':'Thêm'} cấu hình giá</h3>
        <form onSubmit={save} noValidate>
          <Field label="Mã cấu hình" error={validationErrors.code}>
            <input name="code" value={form.code} onChange={changeField} maxLength={64} required aria-invalid={Boolean(validationErrors.code)}/>
          </Field>
          <Field label="Nhóm phụ trội">
            <select name="category" value={form.category} onChange={changeField}>
              {Object.entries(pricingCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            </select>
          </Field>
          <Field label="Tên cấu hình" error={validationErrors.label}>
            <input name="label" value={form.label} onChange={changeField} maxLength={200} required aria-invalid={Boolean(validationErrors.label)}/>
          </Field>
          <Field label="Giá phụ trội (VND)" error={validationErrors.amount}>
            <input type="number" name="amount" value={form.amount} onChange={changeField} min="0" max="2147483647" step="1" required aria-invalid={Boolean(validationErrors.amount)}/>
          </Field>
          {form.category==='time'&&<>
            <Field label="Từ giờ (0–23)" error={validationErrors.from_hour}>
              <input type="number" name="from_hour" value={form.from_hour} onChange={changeField} min="0" max="23" step="1" required aria-invalid={Boolean(validationErrors.from_hour)}/>
            </Field>
            <Field label="Đến giờ (0–24)" error={validationErrors.to_hour}>
              <input type="number" name="to_hour" value={form.to_hour} onChange={changeField} min="0" max="24" step="1" required aria-invalid={Boolean(validationErrors.to_hour)}/>
            </Field>
          </>}
          <ErrorText error={error}/>
          <div className="admin-form-actions">
            <Button type="submit" disabled={saving}>{saving?'Đang lưu…':editingId?'Cập nhật':'Thêm mới'}</Button>
            {editingId&&<Button type="button" className="secondary" onClick={reset} disabled={saving}>Hủy sửa</Button>}
          </div>
        </form>
      </Card>
      <Card><div className="admin-list-heading"><h3>Danh sách cấu hình giá</h3><span>{rows.length} mục</span></div>
        <ErrorText error={query.error}/>
        {message&&<p role="status" className="success">{message}</p>}
        {query.isPending?<p>Đang tải bảng giá…</p>:rows.length?
          <div className="table-wrap"><table><thead><tr><th>Tên</th><th>Mã</th><th>Nhóm</th><th>Mức giá</th><th>Khung giờ</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{rows.map(row=><tr key={row.id}>
              <td>{row.label}</td><td>{row.code}</td><td>{pricingCategories[row.category]||row.category}</td>
              <td>{money(Number(row.amount))}</td>
              <td>{row.category==='time'?`${row.from_hour}:00–${row.to_hour}:00`:'—'}</td>
              <td>{row.enabled?'Đang bật':'Đang tắt'}</td>
              <td><div className="admin-row-actions">
                <Button type="button" className="secondary" onClick={()=>edit(row)} disabled={saving}>Sửa</Button>
                <Button type="button" className="secondary" onClick={()=>toggle(row)} disabled={saving}>{row.enabled?'Tắt':'Bật'}</Button>
                <Button type="button" className="secondary admin-delete" onClick={()=>remove(row)} disabled={saving}>Xóa</Button>
              </div></td>
            </tr>)}</tbody>
          </table></div>:<p>Chưa có cấu hình giá.</p>}
      </Card>
    </div>
  </section>;
}
