import {test,expect} from '@playwright/test';
const core=process.env.TEST_API_URL||'http://localhost:3000';
const mailpit=process.env.MAILPIT_URL||'http://localhost:8025';

test('guest payment retry, QR email, lookup, refund and seats released',async({page,request})=>{
  const shows=(await (await request.get(core+'/showtimes?pageSize=100')).json()).items;
  const show=shows.find(s=>+new Date(s.starts_at)-Date.now()>3*3600000);
  test.skip(!show,'Create a test showtime more than three hours in the future');
  const email='d-'+Date.now()+'@cinema.test';
  await page.goto('/book/'+show.id);
  const seat=page.locator('.seat.available').first();
  await expect(seat).toBeVisible();
  const seatLabel=await seat.getAttribute('aria-label');
  const seatName=seatLabel.split(',')[0].replace('Ghế ','');
  await seat.click();await page.getByRole('button',{name:'Giữ 1 ghế'}).click();
  await expect(page.getByText(/Ghế đã giữ/)).toBeVisible();
  await page.getByLabel('Họ tên').fill('Khách kiểm thử D');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Số điện thoại').fill('0901234567');
  await page.getByRole('button',{name:'Tiếp tục thanh toán'}).click();
  await page.getByRole('button',{name:'Mô phỏng thất bại'}).click();
  await expect(page.getByText(/Thanh toán thất bại/)).toBeVisible();
  await page.getByRole('button',{name:'Mô phỏng thành công'}).click();
  await expect(page.getByText(/Đặt vé thành công/)).toBeVisible();
  const code=await page.getByText('Mã đặt chỗ:').locator('strong').textContent();
  let mailId;
  await expect.poll(async()=>{
    const list=await (await request.get(mailpit+'/api/v1/search?query='+encodeURIComponent('to:'+email))).json();
    mailId=list.messages?.[0]?.ID;return Boolean(mailId);
  },{timeout:30000}).toBe(true);
  const message=await (await request.get(mailpit+'/api/v1/message/'+mailId)).json();
  expect(JSON.stringify(message)).toContain('ticket-qr.png');
  expect(JSON.stringify(message)).toContain(code);

  await page.getByRole('main')
    .getByRole('link', {name: 'Tra cứu vé', exact: true})
    .click();
  await page.getByRole('button',{name:'Tra cứu',exact:true}).click();
  await expect(page.getByText('Trạng thái: Đã xác nhận')).toBeVisible();
  await page.getByLabel('Email đặt vé (khách vãng lai)').fill(email);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Hủy vé khách vãng lai'}).click();
  await expect(page.getByText('Trạng thái: Đã hủy / hoàn tiền giả lập')).toBeVisible();
  const seats=(await (await request.get(core+'/showtimes/'+show.id+'/seats')).json()).seats;
  const released=seats.find(s=>s.row_label+s.number===seatName);
  expect(released?.status).toBe('available');
});
