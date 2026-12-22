import {test,expect,request} from '@playwright/test';

const apiBase=process.env.TEST_API_URL||'http://localhost:3000';
const webOrigin=process.env.TEST_WEB_URL||'http://localhost:5173';
const adminEmail='admin@cinema.test';
const adminPassword=process.env.DEMO_PASSWORD||'DemoCinema!2026';

async function adminApi(){
  const loginContext=await request.newContext({baseURL:apiBase,extraHTTPHeaders:{origin:webOrigin}});
  let accessToken;
  try{
    const login=await loginContext.post('/auth/login',{data:{email:adminEmail,password:adminPassword}});
    if(!login.ok()){
      const body=await login.text();
      throw new Error(`Admin API login failed (${login.status()}): ${body}`);
    }
    ({accessToken}=await login.json());
  }finally{
    await loginContext.dispose();
  }
  return request.newContext({
    baseURL:apiBase,
    extraHTTPHeaders:{origin:webOrigin,authorization:`Bearer ${accessToken}`},
  });
}

async function apiCall(context,method,path,data){
  const response=await context[method](path,data===undefined?{}:{data});
  if(!response.ok())throw new Error(`${method.toUpperCase()} ${path} failed (${response.status()}): ${await response.text()}`);
  return response.status()===204?null:response.json();
}

async function deleteIfPresent(context,path){
  const response=await context.delete(path);
  if(![200,404].includes(response.status()))
    throw new Error(`DELETE ${path} failed (${response.status()}): ${await response.text()}`);
}

function vietnamDate(offsetDays=2){
  const parts=new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',
  }).format(new Date()).split('-').map(Number);
  const date=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]+offsetDays,5,0,0));
  return date;
}

test('public movie and showtime search, filters, pagination, and viewport widths',async({page})=>{
  const api=await adminApi();
  const suffix=Date.now().toString(36);
  const prefix=`B06-${suffix}`;
  const ids={genre:null,movies:[],showtimes:[]};
  try{
    const cinemas=await apiCall(api,'get','/cinemas?pageSize=100');
    const rooms=await apiCall(api,'get','/rooms?pageSize=100');
    const room=rooms[0];
    expect(room,'The demo database must contain a room for the catalog fixture').toBeTruthy();
    const genre=await apiCall(api,'post','/genres',{name:`${prefix}-genre`});
    ids.genre=genre.id;

    for(let index=0;index<13;index++){
      const movie=await apiCall(api,'post','/movies',{
        title:`${prefix}-film-${String(index).padStart(2,'0')}`,
        description:'Temporary Playwright catalog fixture',
        genre_id:genre.id,duration:60,poster:'',
      });
      ids.movies.push(movie.id);
      const startsAt=vietnamDate(index+2);
      const showtime=await apiCall(api,'post','/showtimes',{
        movie_id:movie.id,room_id:room.id,starts_at:startsAt.toISOString(),
        ends_at:new Date(+startsAt+60*60*1000).toISOString(),
        format:'3D',base_price:70000,
      });
      ids.showtimes.push(showtime.id);
      await apiCall(api,'patch',`/showtimes/${showtime.id}/status`,{status:'on_sale'});
    }

    await page.goto('/');
    await page.getByLabel('Tìm phim').fill(prefix);
    await page.getByLabel('Thể loại').selectOption(genre.id);
    await expect(page.locator('.movie')).toHaveCount(12);
    await expect(page.getByText('Trang 1 / 2 · 13 kết quả')).toBeVisible();
    await expect(page.getByRole('link',{name:'Chọn ghế'})).toHaveCount(12);

    const pagers=page.getByRole('navigation',{name:'Điều hướng phân trang'});
    await expect(pagers).toHaveCount(2);
    await pagers.nth(0).getByRole('button',{name:'Trang sau'}).click();
    await expect(page.locator('.movie')).toHaveCount(1);
    await expect(pagers.nth(0)).toContainText('Trang 2 / 2');
    await pagers.nth(1).getByRole('button',{name:'Trang sau'}).click();
    await expect(page.locator('.show')).toHaveCount(1);
    await expect(pagers.nth(1)).toContainText('Trang 2 / 2');

    const firstStart=vietnamDate(2);
    const date=new Intl.DateTimeFormat('en-CA',{
      timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',
    }).format(firstStart);
    await page.getByLabel('Rạp').selectOption(room.cinema_id);
    await page.getByLabel('Định dạng').selectOption('3D');
    await page.getByLabel('Ngày').fill(date);
    await page.getByLabel('Giờ').selectOption('12');
    await expect(page.locator('.show')).toHaveCount(1);
    await expect(page.locator('.show')).toContainText(`${prefix}-film-00`);

    for(const width of [360,768,1280]){
      await page.setViewportSize({width,height:900});
      const viewport=await page.evaluate(()=>({
        width:document.documentElement.clientWidth,
        scrollWidth:document.documentElement.scrollWidth,
      }));
      expect(viewport.scrollWidth,`public page overflows at ${width}px`).toBeLessThanOrEqual(viewport.width);
    }
  }finally{
    for(const id of [...ids.showtimes].reverse())await deleteIfPresent(api,`/showtimes/${id}`);
    for(const id of [...ids.movies].reverse())await deleteIfPresent(api,`/movies/${id}`);
    if(ids.genre)await deleteIfPresent(api,`/genres/${ids.genre}`);
    await api.dispose();
  }
});

test('admin CRUD for catalog, seat layout, showtimes, and pricing rules',async({page})=>{
  const api=await adminApi();
  const suffix=Date.now().toString(36);
  const genreName=`B06-${suffix}-genre`;
  const updatedGenreName=`${genreName}-edited`;
  const roomName=`B06-${suffix}-room`;
  const ruleCode=`b06-${suffix}`;
  const ids={genre:null,room:null,seat:null,showtime:null,pricingRule:null};
  try{
    await page.goto('/login');
    await page.getByLabel('Email').fill(adminEmail);
    await page.getByLabel('Mật khẩu').fill(adminPassword);
    await page.getByRole('button',{name:'Đăng nhập'}).click();
    await expect(page.getByRole('link',{name:'Vận hành'})).toBeVisible();
    await page.getByRole('link',{name:'Vận hành'}).click();
    await expect(page.getByRole('heading',{name:'Quản lý danh mục'})).toBeVisible();

    await page.getByLabel('Loại danh mục').selectOption('genres');
    await page.getByLabel('Tên thể loại').fill(genreName);
    await page.getByRole('button',{name:'Thêm mới'}).click();
    let genreRow=page.getByRole('row').filter({hasText:genreName});
    await expect(genreRow).toBeVisible();
    ids.genre=(await apiCall(api,'get','/genres?pageSize=100')).find(row=>row.name===genreName)?.id;
    expect(ids.genre).toBeTruthy();
    await genreRow.getByRole('button',{name:'Sửa'}).click();
    await page.getByLabel('Tên thể loại').fill(updatedGenreName);
    await page.getByRole('button',{name:'Cập nhật'}).click();
    genreRow=page.getByRole('row').filter({hasText:updatedGenreName});
    await expect(genreRow).toBeVisible();

    await page.getByLabel('Loại danh mục').selectOption('rooms');
    const cinemas=await apiCall(api,'get','/cinemas?pageSize=100');
    expect(cinemas.length).toBeGreaterThan(0);
    await page.getByLabel('Cụm rạp').selectOption(cinemas[0].id);
    await page.getByLabel('Tên phòng').fill(roomName);
    await page.getByRole('button',{name:'Thêm mới'}).click();
    let roomRow=page.getByRole('row').filter({hasText:roomName});
    await expect(roomRow).toBeVisible();
    ids.room=(await apiCall(api,'get','/rooms?pageSize=100')).find(row=>row.name===roomName)?.id;
    expect(ids.room).toBeTruthy();
    await roomRow.getByRole('button',{name:'Sơ đồ ghế'}).click();
    await expect(page.getByRole('group',{name:`Sơ đồ ghế phòng ${roomName}`})).toBeVisible();
    for(const width of [360,768,1280]){
      await page.setViewportSize({width,height:900});
      const viewport=await page.evaluate(()=>({
        width:document.documentElement.clientWidth,
        scrollWidth:document.documentElement.scrollWidth,
      }));
      expect(viewport.scrollWidth,`admin room editor overflows at ${width}px`).toBeLessThanOrEqual(viewport.width);
    }
    await page.getByRole('button',{name:'Thêm ghế A1'}).click();
    await expect(page.getByRole('button',{name:'A1, regular'})).toBeVisible();
    await page.getByRole('button',{name:'Lưu sơ đồ'}).click();
    await expect(page.getByText('Đã lưu và tải lại sơ đồ ghế thành công')).toBeVisible();
    ids.seat=(await apiCall(api,'get',`/rooms/${ids.room}/seats`)).seats[0]?.id;
    expect(ids.seat).toBeTruthy();

    const operations=page.locator('.showtime-admin');
    const movies=(await apiCall(api,'get','/movies?pageSize=100')).items;
    await operations.getByLabel('Phim').selectOption(movies[0].id);
    await operations.getByLabel('Cụm rạp').selectOption(cinemas[0].id);
    await operations.getByLabel('Phòng').selectOption(ids.room);
    const startsAt=await page.evaluate(()=>{
      const date=new Date();
      date.setDate(date.getDate()+2);
      date.setHours(12,0,0,0);
      const pad=value=>String(value).padStart(2,'0');
      return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    });
    await operations.getByLabel('Giờ bắt đầu').fill(startsAt);
    await operations.getByLabel('Giá cơ bản (VND)').fill('77001');
    await operations.getByRole('button',{name:'Tạo suất chiếu'}).click();
    await expect(operations.getByText('Đã tạo suất chiếu thành công')).toBeVisible();
    ids.showtime=(await apiCall(api,'get','/operations/showtimes')).find(show=>show.room===roomName)?.id;
    expect(ids.showtime).toBeTruthy();
    let showRow=operations.getByRole('row').filter({hasText:roomName});
    await showRow.getByRole('button',{name:'Sửa'}).click();
    await operations.getByLabel('Giá cơ bản (VND)').fill('77002');
    await operations.getByRole('button',{name:'Cập nhật'}).click();
    await expect(operations.getByText('Đã cập nhật suất chiếu thành công')).toBeVisible();
    showRow=operations.getByRole('row').filter({hasText:roomName});
    page.once('dialog',dialog=>dialog.accept());
    await showRow.getByRole('button',{name:'Xóa'}).click();
    await expect(showRow).toHaveCount(0);

    const pricing=page.locator('.pricing-admin');
    await pricing.getByLabel('Mã cấu hình').fill(ruleCode);
    await pricing.getByLabel('Tên cấu hình').fill(`B06 ${suffix}`);
    await pricing.getByLabel('Giá phụ trội (VND)').fill('1234');
    await pricing.getByRole('button',{name:'Thêm mới'}).click();
    let ruleRow=pricing.getByRole('row').filter({hasText:ruleCode});
    await expect(ruleRow).toBeVisible();
    ids.pricingRule=(await apiCall(api,'get','/pricing-rules')).find(rule=>rule.code===ruleCode)?.id;
    expect(ids.pricingRule).toBeTruthy();
    await ruleRow.getByRole('button',{name:'Sửa'}).click();
    await pricing.getByLabel('Tên cấu hình').fill(`B06 ${suffix} edited`);
    await pricing.getByRole('button',{name:'Cập nhật'}).click();
    ruleRow=pricing.getByRole('row').filter({hasText:ruleCode});
    await expect(ruleRow).toContainText('edited');
    await ruleRow.getByRole('button',{name:'Tắt'}).click();
    await expect(ruleRow).toContainText('Đang tắt');
    await ruleRow.getByRole('button',{name:'Bật'}).click();
    await expect(ruleRow).toContainText('Đang bật');
    page.once('dialog',dialog=>dialog.accept());
    await ruleRow.getByRole('button',{name:'Xóa'}).click();
    await expect(ruleRow).toHaveCount(0);

    await page.getByRole('button',{name:'Đóng'}).click();
    await deleteIfPresent(api,`/seats/${ids.seat}`);
    ids.seat=null;
    roomRow=page.getByRole('row').filter({hasText:roomName});
    page.once('dialog',dialog=>dialog.accept());
    await roomRow.getByRole('button',{name:'Xóa'}).click();
    await expect(roomRow).toHaveCount(0);
    ids.room=null;

    genreRow=page.getByRole('row').filter({hasText:updatedGenreName});
    page.once('dialog',dialog=>dialog.accept());
    await genreRow.getByRole('button',{name:'Xóa'}).click();
    await expect(genreRow).toHaveCount(0);
    ids.genre=null;
  }finally{
    if(!ids.room)
      ids.room=(await apiCall(api,'get','/rooms?pageSize=100')).find(room=>room.name===roomName)?.id;
    if(!ids.showtime&&ids.room)
      ids.showtime=(await apiCall(api,'get','/operations/showtimes')).find(show=>show.room===roomName)?.id;
    if(!ids.seat&&ids.room)
      ids.seat=(await apiCall(api,'get',`/rooms/${ids.room}/seats`)).seats[0]?.id;
    if(!ids.pricingRule)
      ids.pricingRule=(await apiCall(api,'get','/pricing-rules')).find(rule=>rule.code===ruleCode)?.id;
    if(!ids.genre)
      ids.genre=(await apiCall(api,'get','/genres?pageSize=100'))
        .find(genre=>[genreName,updatedGenreName].includes(genre.name))?.id;
    if(ids.showtime)await deleteIfPresent(api,`/showtimes/${ids.showtime}`);
    if(ids.seat)await deleteIfPresent(api,`/seats/${ids.seat}`);
    if(ids.room)await deleteIfPresent(api,`/rooms/${ids.room}`);
    if(ids.pricingRule)await deleteIfPresent(api,`/pricing-rules/${ids.pricingRule}`);
    if(ids.genre)await deleteIfPresent(api,`/genres/${ids.genre}`);
    await api.dispose();
  }
});
