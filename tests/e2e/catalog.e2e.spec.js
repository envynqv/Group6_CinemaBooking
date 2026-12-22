import {test,expect,request} from '@playwright/test';

const apiBase=process.env.TEST_API_URL||'http://localhost:3000';
const webOrigin=process.env.TEST_WEB_URL||'http://localhost:5173';
const adminEmail='admin@cinema.test';
const adminPassword=process.env.DEMO_PASSWORD||'DemoCinema!2026';

async function adminApi(logStep=()=>{}){
  const loginContext=await request.newContext({baseURL:apiBase,extraHTTPHeaders:{origin:webOrigin}});
  let accessToken;
  try{
    logStep('API login request');
    const login=await loginContext.post('/auth/login',{data:{email:adminEmail,password:adminPassword}});
    logStep(`API login response ${login.status()}`);
    if(!login.ok()){
      const body=await login.text();
      throw new Error(`Admin API login failed (${login.status()}): ${body}`);
    }
    ({accessToken}=await login.json());
  }finally{
    await loginContext.dispose();
    logStep('API login context disposed');
  }
  const context=await request.newContext({
    baseURL:apiBase,
    extraHTTPHeaders:{origin:webOrigin,authorization:`Bearer ${accessToken}`},
  });
  logStep('authenticated API context ready');
  return context;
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
      const startsAt=vietnamDate(index+4);
      const showtime=await apiCall(api,'post','/showtimes',{
        movie_id:movie.id,room_id:room.id,starts_at:startsAt.toISOString(),
        ends_at:new Date(+startsAt+60*60*1000).toISOString(),
        format:'3D',base_price:70000,
      });
      ids.showtimes.push(showtime.id);
      await apiCall(api,'patch',`/showtimes/${showtime.id}/status`,{status:'on_sale'});
    }

    await page.goto('/');
    const movieFilters=page.locator('.filters').filter({has:page.getByLabel('Tìm phim')});
    const showtimes=page.locator('#showtimes');
    await movieFilters.getByLabel('Tìm phim').fill(prefix);
    await movieFilters.getByLabel('Thể loại').selectOption(genre.id);
    await expect(page.locator('.movie')).toHaveCount(12);
    const pagers=page.getByRole('navigation',{name:'Điều hướng phân trang'});
    await expect(pagers).toHaveCount(2);
    const moviePager=pagers.nth(0);
    const showtimePager=showtimes.getByRole('navigation',{name:'Điều hướng phân trang'});
    await expect(moviePager.getByText('Trang 1 / 2 · 13 kết quả',{exact:true})).toBeVisible();
    await expect(showtimes.getByRole('link',{name:'Chọn ghế'})).toHaveCount(12);

    await moviePager.getByRole('button',{name:'Trang sau'}).click();
    await expect(page.locator('.movie')).toHaveCount(1);
    await expect(moviePager).toContainText('Trang 2 / 2');
    await showtimePager.getByRole('button',{name:'Trang sau'}).click();
    await expect(showtimes.locator('.show')).toHaveCount(1);
    await expect(showtimePager).toContainText('Trang 2 / 2');

    const firstStart=vietnamDate(4);
    const date=new Intl.DateTimeFormat('en-CA',{
      timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',
    }).format(firstStart);
    await showtimes.getByLabel('Rạp').selectOption(room.cinema_id);
    await showtimes.getByLabel('Định dạng').selectOption('3D');
    await showtimes.getByLabel('Ngày').fill(date);
    await showtimes.getByLabel('Giờ').selectOption('12');
    await expect(showtimes.locator('.show')).toHaveCount(1);
    await expect(showtimes.locator('.show')).toContainText(`${prefix}-film-00`);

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
  const t0=Date.now();
  const logStep=message=>console.log('[catalog-e2e]',Date.now()-t0,message);
  logStep('admin catalog test start');
  const api=await adminApi(logStep);
  const suffix=Date.now().toString(36);
  const genreName=`B06-${suffix}-genre`;
  const updatedGenreName=`${genreName}-edited`;
  const roomName=`B06-${suffix}-room`;
  const ruleCode=`b06-${suffix}`;
  const ids={genre:null,room:null,seat:null,showtime:null,pricingRule:null};
  try{
    logStep('UI login start');
    await page.goto('/login');
    await page.getByLabel('Email').fill(adminEmail);
    await page.getByLabel('Mật khẩu').fill(adminPassword);
    await page.getByRole('button',{name:'Đăng nhập'}).click();
    await expect(page.getByRole('link',{name:'Vận hành'})).toBeVisible();
    logStep('UI login complete');
    await page.getByRole('link',{name:'Vận hành'}).click();
    await expect(page.getByRole('heading',{name:'Quản lý danh mục'})).toBeVisible();
    logStep('admin page loaded');

    const catalogSection=page.locator('section.admin-management')
      .filter({has:page.getByRole('heading',{name:'Quản lý danh mục'})});
    const catalogFormPanel=catalogSection.locator('.admin-layout > .panel')
      .filter({has:page.getByRole('heading',{name:/^(Thêm|Cập nhật) /})});
    logStep('genre create start');
    await catalogSection.getByLabel('Loại danh mục').selectOption('genres');
    await catalogFormPanel.getByLabel('Tên thể loại').fill(genreName);
    await catalogFormPanel.getByRole('button',{name:'Thêm mới'}).click();
    let genreRow=page.getByRole('row').filter({hasText:genreName});
    await expect(genreRow).toBeVisible();
    ids.genre=(await apiCall(api,'get','/genres?pageSize=100')).find(row=>row.name===genreName)?.id;
    expect(ids.genre).toBeTruthy();
    logStep('genre create verified');
    await genreRow.getByRole('button',{name:'Sửa'}).click();
    await catalogFormPanel.getByLabel('Tên thể loại').fill(updatedGenreName);
    await catalogFormPanel.getByRole('button',{name:'Cập nhật'}).click();
    genreRow=page.getByRole('row').filter({hasText:updatedGenreName});
    await expect(genreRow).toBeVisible();
    logStep('genre update verified');

    logStep('room create start');
    await catalogSection.getByLabel('Loại danh mục').selectOption('rooms');
    const cinemas=await apiCall(api,'get','/cinemas?pageSize=100');
    expect(cinemas.length).toBeGreaterThan(0);
    await catalogFormPanel.getByLabel('Cụm rạp').selectOption(cinemas[0].id);
    await catalogFormPanel.getByLabel('Tên phòng').fill(roomName);
    await catalogFormPanel.getByRole('button',{name:'Thêm mới'}).click();
    let roomRow=page.getByRole('row').filter({hasText:roomName});
    await expect(roomRow).toBeVisible();
    ids.room=(await apiCall(api,'get','/rooms?pageSize=100')).find(row=>row.name===roomName)?.id;
    expect(ids.room).toBeTruthy();
    logStep('room created and ID verified');
    await roomRow.getByRole('button',{name:'Sơ đồ ghế'}).click();
    const roomEditor=page.locator('.room-editor');
    const seatGrid=roomEditor.getByRole('group',{name:`Sơ đồ ghế phòng ${roomName}`});
    await expect(seatGrid).toBeVisible();
    logStep('room editor loaded');
    for(const width of [360,768,1280]){
      logStep(`viewport check ${width}px start`);
      await page.setViewportSize({width,height:900});
      const viewport=await page.evaluate(()=>{
        const width=window.innerWidth;
        const overflowingElements=[document.documentElement,document.body,...document.body.querySelectorAll('*')]
          .map(element=>{
            const rect=element.getBoundingClientRect();
            return {element,rect,overflow:Math.max(rect.right-width,element.scrollWidth-width)};
          })
          .filter(({rect,element})=>rect.right>width||element.scrollWidth>width)
          .sort((a,b)=>b.overflow-a.overflow)
          .slice(0,10)
          .map(({element,rect})=>({
            tag:element.tagName.toLowerCase(),
            className:typeof element.className==='string'?element.className:element.className?.baseVal||'',
            right:Math.round(rect.right),
            scrollWidth:element.scrollWidth,
          }));
        return {
          width,
          clientWidth:document.documentElement.clientWidth,
          scrollWidth:document.documentElement.scrollWidth,
          overflowingElements,
        };
      });
      expect(
        viewport.scrollWidth,
        `admin room editor overflows at ${width}px: ${JSON.stringify(viewport.overflowingElements)}`,
      ).toBeLessThanOrEqual(viewport.clientWidth);
      logStep(`viewport check ${width}px complete`);
    }
    logStep('add seat A1 start');
    await seatGrid.getByRole('button',{name:'Thêm ghế A1'}).click();
    await expect(seatGrid.getByRole('button',{name:'A1, regular'})).toBeVisible();
    logStep('save seat layout start');
    await roomEditor.getByRole('button',{name:'Lưu sơ đồ'}).click();
    await expect(roomEditor.getByText('Đã lưu và tải lại sơ đồ ghế thành công')).toBeVisible();
    logStep('seat layout save verified');
    ids.seat=(await apiCall(api,'get',`/rooms/${ids.room}/seats`)).seats[0]?.id;
    expect(ids.seat).toBeTruthy();
    logStep('seat ID verified');

    const operations=page.locator('.showtime-admin');
    logStep('GET movies for showtime form start');
    const movies=(await apiCall(api,'get','/movies?pageSize=100')).items;
    logStep(`GET movies complete (${movies.length} results)`);
    expect(movies.length,'The showtime form requires at least one movie').toBeGreaterThan(0);
    await expect(operations).toBeVisible();
    const movieSelect=operations.getByLabel('Phim');
    logStep('waiting for showtime movie options');
    await expect(movieSelect.locator('option').nth(1)).toBeAttached();
    const movieOptionIds=await movieSelect.locator('option').evaluateAll(options=>options.map(option=>option.value));
    const movieId=movies.find(movie=>movieOptionIds.includes(movie.id))?.id;
    expect(movieId,`No API movie matches the showtime form options (${movieOptionIds.length} options)`).toBeTruthy();
    logStep('movie option matched; selecting');
    await movieSelect.selectOption(movieId);
    logStep('movie selected');
    logStep('selecting cinema');
    await operations.getByLabel('Cụm rạp').selectOption(cinemas[0].id);
    logStep('cinema selected');
    const roomSelect=operations.getByLabel('Phòng');
    logStep('waiting for newly created room option');
    await expect(roomSelect.locator(`option[value="${ids.room}"]`)).toHaveCount(1);
    logStep('new room option available; selecting');
    await roomSelect.selectOption(ids.room);
    logStep('room selected');
    const startsAt=await page.evaluate(()=>{
      const date=new Date();
      date.setDate(date.getDate()+4);
      date.setHours(12,0,0,0);
      const pad=value=>String(value).padStart(2,'0');
      return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    });
    await operations.getByLabel('Giờ bắt đầu').fill(startsAt);
    await operations.getByLabel('Giá cơ bản (VND)').fill('77001');
    logStep('showtime create submit start');
    await operations.getByRole('button',{name:'Tạo suất chiếu'}).click();
    await expect(operations.getByText('Đã tạo suất chiếu thành công')).toBeVisible();
    logStep('showtime create verified');
    ids.showtime=(await apiCall(api,'get','/operations/showtimes')).find(show=>show.room===roomName)?.id;
    expect(ids.showtime).toBeTruthy();
    logStep('showtime ID verified');
    let showRow=operations.getByRole('row').filter({hasText:roomName});
    await showRow.getByRole('button',{name:'Sửa'}).click();
    await operations.getByLabel('Giá cơ bản (VND)').fill('77002');
    await operations.getByRole('button',{name:'Cập nhật'}).click();
    await expect(operations.getByText('Đã cập nhật suất chiếu thành công')).toBeVisible();
    logStep('showtime update verified');
    showRow=operations.getByRole('row').filter({hasText:roomName});
    page.once('dialog',dialog=>dialog.accept());
    await showRow.getByRole('button',{name:'Xóa'}).click();
    await expect(showRow).toHaveCount(0);
    logStep('showtime delete verified');

    const pricing=page.locator('.pricing-admin');
    logStep('pricing rule create start');
    await pricing.getByLabel('Mã cấu hình').fill(ruleCode);
    await pricing.getByLabel('Tên cấu hình').fill(`B06 ${suffix}`);
    await pricing.getByLabel('Giá phụ trội (VND)').fill('1234');
    await pricing.getByRole('button',{name:'Thêm mới'}).click();
    let ruleRow=pricing.getByRole('row').filter({hasText:ruleCode});
    await expect(ruleRow).toBeVisible();
    logStep('pricing rule row visible');
    ids.pricingRule=(await apiCall(api,'get','/pricing-rules')).find(rule=>rule.code===ruleCode)?.id;
    expect(ids.pricingRule).toBeTruthy();
    logStep('pricing rule ID verified');
    await ruleRow.getByRole('button',{name:'Sửa'}).click();
    await pricing.getByLabel('Tên cấu hình').fill(`B06 ${suffix} edited`);
    await pricing.getByRole('button',{name:'Cập nhật'}).click();
    ruleRow=pricing.getByRole('row').filter({hasText:ruleCode});
    await expect(ruleRow).toContainText('edited');
    logStep('pricing rule update verified');
    await ruleRow.getByRole('button',{name:'Tắt'}).click();
    await expect(ruleRow).toContainText('Đang tắt');
    await ruleRow.getByRole('button',{name:'Bật'}).click();
    await expect(ruleRow).toContainText('Đang bật');
    logStep('pricing rule toggle verified');
    page.once('dialog',dialog=>dialog.accept());
    await ruleRow.getByRole('button',{name:'Xóa'}).click();
    await expect(ruleRow).toHaveCount(0);
    logStep('pricing rule delete verified');

    logStep('closing room editor');
    await roomEditor.getByRole('button',{name:'Đóng'}).click();
    logStep('room editor closed');
    logStep('deleting seat fixture');
    await deleteIfPresent(api,`/seats/${ids.seat}`);
    ids.seat=null;
    logStep('seat fixture deleted');
    logStep('locating room row for cleanup');
    roomRow=page.getByRole('row').filter({hasText:roomName});
    await expect(roomRow).toBeVisible();
    logStep('room row visible for cleanup');
    logStep('deleting room fixture from UI');
    page.once('dialog',dialog=>dialog.accept());
    await roomRow.getByRole('button',{name:'Xóa'}).click();
    await expect(roomRow).toHaveCount(0);
    ids.room=null;
    logStep('room fixture deleted from UI');

    logStep('switching catalog list to genres for cleanup');
    await catalogSection.getByLabel('Loại danh mục').selectOption('genres');
    logStep('catalog list switched to genres');
    genreRow=page.getByRole('row').filter({hasText:updatedGenreName});
    await expect(genreRow).toBeVisible();
    logStep('edited genre row visible for cleanup');
    logStep('deleting genre fixture from UI');
    page.once('dialog',dialog=>dialog.accept());
    await genreRow.getByRole('button',{name:'Xóa'}).click();
    await expect(genreRow).toHaveCount(0);
    ids.genre=null;
    logStep('genre fixture deleted from UI');
    logStep('UI fixture cleanup complete');
  }finally{
    logStep('finally cleanup start');
    if(!ids.room){
      logStep('cleanup lookup room ID');
      ids.room=(await apiCall(api,'get','/rooms?pageSize=100')).find(room=>room.name===roomName)?.id;
    }
    if(!ids.showtime&&ids.room){
      logStep('cleanup lookup showtime ID');
      ids.showtime=(await apiCall(api,'get','/operations/showtimes')).find(show=>show.room===roomName)?.id;
    }
    if(!ids.seat&&ids.room){
      logStep('cleanup lookup seat ID');
      ids.seat=(await apiCall(api,'get',`/rooms/${ids.room}/seats`)).seats[0]?.id;
    }
    if(!ids.pricingRule){
      logStep('cleanup lookup pricing rule ID');
      ids.pricingRule=(await apiCall(api,'get','/pricing-rules')).find(rule=>rule.code===ruleCode)?.id;
    }
    if(!ids.genre){
      logStep('cleanup lookup genre ID');
      ids.genre=(await apiCall(api,'get','/genres?pageSize=100'))
        .find(genre=>[genreName,updatedGenreName].includes(genre.name))?.id;
    }
    logStep('cleanup deleting fixtures');
    if(ids.showtime)await deleteIfPresent(api,`/showtimes/${ids.showtime}`);
    if(ids.seat)await deleteIfPresent(api,`/seats/${ids.seat}`);
    if(ids.room)await deleteIfPresent(api,`/rooms/${ids.room}`);
    if(ids.pricingRule)await deleteIfPresent(api,`/pricing-rules/${ids.pricingRule}`);
    if(ids.genre)await deleteIfPresent(api,`/genres/${ids.genre}`);
    await api.dispose();
    logStep('finally cleanup complete');
  }
});
