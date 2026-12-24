import React,{useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {api} from './api';
import {Card,ErrorText,Field} from './ui';
import {dateTime,money} from '@cinema/shared';
import {Film,Clock,MapPin} from 'lucide-react';

const pageSize=12;

function pageFrom(params,key){
  const value=Number(params.get(key));
  return Number.isSafeInteger(value)&&value>0?value:1;
}

function queryString(values){
  return new URLSearchParams(Object.entries(values)
    .filter(([,value])=>value!==''&&value!==undefined&&value!==null)).toString();
}

function MovieCard({m,i=0}){
  return <Link className="movie" to={'/movies/'+m.id}>
    <div className={'poster poster-'+i%3}>
      {m.poster?<img src={m.poster} alt={'Poster '+m.title} loading="lazy"/>:<>
        <Film size={46}/><span> CINEMA ORIGINALS</span><strong>{m.title}</strong>
      </>}
    </div>
    <div className="movie-info">
      <h3>{m.title}</h3><span><Clock size={15}/> {m.duration} phút</span>
      <b> Xem lịch chiếu →</b>
    </div>
  </Link>;
}

function PageControls({data,page,onChange}){
  const pages=Math.max(1,Math.ceil((data?.total||0)/(data?.pageSize||pageSize)));
  if(pages<2)return null;
  return <nav className="pagination" aria-label="Điều hướng phân trang">
    <button type="button" className="btn" disabled={page<=1} onClick={()=>onChange(page-1)}>
      Trang trước
    </button>
    <span>Trang {page} / {pages} · {data.total} kết quả</span>
    <button type="button" className="btn" disabled={page>=pages} onClick={()=>onChange(page+1)}>
      Trang sau
    </button>
  </nav>;
}

export function Home(){
  const [sp,setSp]=useSearchParams();
  const q=sp.get('q')||'',genreId=sp.get('genreId')||'',format=sp.get('format')||'';
  const date=sp.get('date')||'',cinemaId=sp.get('cinemaId')||'',hour=sp.get('hour')||'';
  const moviePage=pageFrom(sp,'moviePage'),showtimePage=pageFrom(sp,'showtimePage');
  const movieParams={q,genreId,page:moviePage,pageSize};
  const showParams={q,format,date,cinemaId,hour,page:showtimePage,pageSize};
  const movies=useQuery({
    queryKey:['movies',movieParams],
    queryFn:()=>api('/movies?'+queryString(movieParams)),
  });
  const cinemas=useQuery({queryKey:['cinemas'],queryFn:()=>api('/cinemas')});
  const genres=useQuery({queryKey:['genres'],queryFn:()=>api('/genres?pageSize=100')});
  const show=useQuery({
    queryKey:['shows',showParams],
    queryFn:()=>api('/showtimes?'+queryString(showParams)),
  });
  function change(key,value,reset=[]){
    const params=new URLSearchParams(sp);
    value?params.set(key,value):params.delete(key);
    for(const pageKey of reset)params.delete(pageKey);
    setSp(params,{replace:true});
  }
  const changeMoviePage=page=>change('moviePage',page===1?'':String(page));
  const changeShowtimePage=page=>change('showtimePage',page===1?'':String(page));

  return <>
    <section className="hero"><div>
      <p className="eyebrow">TRẢI NGHIỆM ĐIỆN ẢNH</p>
      <h1>Khoảnh khắc lớn.<br/>Trên màn ảnh lớn.</h1>
      <p>Khám phá phim đang chiếu, chọn suất phù hợp và đặt ghế yêu thích.</p>
      <a className="btn" href="#showtimes">Đặt vé ngay</a>
    </div><div className="hero-art"><Film size={130} strokeWidth={0.7}/></div></section>

    <div className="section-title"><h2>Phim đang chiếu</h2><span>Khám phá ngay</span></div>
    <div className="filters">
      <Field label="Tìm phim">
        <input value={q} onChange={e=>change('q',e.target.value,['moviePage','showtimePage'])}
          placeholder="Nhập tên phim" list="movie-suggestions"/>
        <datalist id="movie-suggestions">
          {movies.data?.items.map(movie=><option key={movie.id} value={movie.title}/>)}
        </datalist>
      </Field>
      <Field label="Thể loại">
        <select value={genreId} onChange={e=>change('genreId',e.target.value,['moviePage'])}>
          <option value="">Tất cả thể loại</option>
          {genres.data?.map(genre=><option key={genre.id} value={genre.id}>{genre.name}</option>)}
        </select>
      </Field>
    </div>
    <ErrorText error={genres.error}/>
    <ErrorText error={movies.error}/>
    {movies.isPending?<p>Đang tải...</p>:movies.data?.items.length===0?
      <p>Chưa có phim phù hợp.</p>:
      <div className="movie-grid">{movies.data?.items.map((movie,index)=>
        <MovieCard key={movie.id} m={movie} i={index}/>)}</div>}
    <PageControls data={movies.data} page={moviePage} onChange={changeMoviePage}/>

    <section id="showtimes"><h2>Lịch chiếu</h2><Card><div className="filters">
      <Field label="Rạp">
        <select value={cinemaId} onChange={e=>change('cinemaId',e.target.value,['showtimePage'])}>
          <option value="">Tất cả rạp</option>
          {cinemas.data?.map(cinema=><option key={cinema.id} value={cinema.id}>{cinema.name}</option>)}
        </select>
      </Field>
      <Field label="Định dạng">
        <select value={format} onChange={e=>change('format',e.target.value,['showtimePage'])}>
          {['','2D','3D','IMAX'].map(value=><option key={value} value={value}>{value||'Tất cả'}</option>)}
        </select>
      </Field>
      <Field label="Ngày">
        <input type="date" value={date} onChange={e=>change('date',e.target.value,['showtimePage'])}/>
      </Field>
      <Field label="Giờ">
        <select value={hour} onChange={e=>change('hour',e.target.value,['showtimePage'])}>
          <option value="">Tất cả</option>
          {Array.from({length:24},(_,index)=><option key={index} value={index}>{index}:00</option>)}
        </select>
      </Field>
    </div></Card>
    <Showtimes query={show} page={showtimePage} onPageChange={changeShowtimePage}/>
    </section>
  </>;
}

function Showtimes({query,page,onPageChange}){
  return <>
    <ErrorText error={query.error}/>
    {query.isPending?<p>Đang tải...</p>:query.data?.items.length===0?
      <p>Chưa có suất chiếu phù hợp.</p>:
      query.data?.items.map(showtime=><Card key={showtime.id} className="show">
        <div>
          <h3>{showtime.title}</h3>
          <p><MapPin size={14}/> {showtime.cinema} · {showtime.room} · {showtime.format}</p>
          <p>{dateTime(showtime.starts_at)} · từ {money(showtime.base_price)}</p>
        </div>
        <Link className="btn" to={'/book/'+showtime.id}>Chọn ghế</Link>
      </Card>)}
    <PageControls data={query.data} page={page} onChange={onPageChange}/>
  </>;
}

export function Movie(){
  const {id}=useParams();
  const [sp,setSp]=useSearchParams();
  const showtimePage=pageFrom(sp,'showtimePage');
  const movie=useQuery({queryKey:['movie',id],queryFn:()=>api('/movies/'+id)});
  const show=useQuery({
    queryKey:['movie-shows',id,showtimePage],
    queryFn:()=>api('/showtimes?'+queryString({movieId:id,page:showtimePage,pageSize})),
  });
  function changeShowtimePage(page){
    const params=new URLSearchParams(sp);
    page===1?params.delete('showtimePage'):params.set('showtimePage',String(page));
    setSp(params,{replace:true});
  }
  return <>
    <Link to="/">← Tất cả phim</Link>
    <ErrorText error={movie.error}/>
    {movie.data&&<Card className="movie-detail">
      <MovieCard m={movie.data}/>
      <div><h1>{movie.data.title}</h1><p>{movie.data.description}</p>
        <p>Thời lượng: {movie.data.duration} phút</p></div>
    </Card>}
    <h2>Suất chiếu</h2>
    <Showtimes query={show} page={showtimePage} onPageChange={changeShowtimePage}/>
  </>;
}
