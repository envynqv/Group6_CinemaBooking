import {test,expect} from '@playwright/test';
test('guest checkout with failed then successful payment',async({page})=>{await page.goto('/');await page.getByRole('link',{name:'Chọn ghế'}).first().click();await page.locator('.seat.available').first().click();await page.getByRole('button',{name:'Giữ 1 ghế'}).click();await expect(page.getByText(/Ghế đã giữ/)).toBeVisible();await page.getByLabel('Họ tên').fill('Khách kiểm thử');await page.getByLabel('Email').fill('guest@cinema.test');await page.getByLabel('Số điện thoại').fill('0901234567');await page.getByRole('button',{name:'Tiếp tục thanh toán'}).click();await page.getByRole('button',{name:'Mô phỏng thất bại'}).click();await expect(page.getByText('Chờ thanh toán',{exact:false})).toBeVisible();await page.getByRole('button',{name:'Mô phỏng thành công'}).click();await expect(page.getByText(/Đặt vé thành công/)).toBeVisible();});
test('customer checkout prefills contact and appears in booking history', async ({page}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('customer@cinema.test');
  await page.getByLabel('Mật khẩu').fill(process.env.DEMO_PASSWORD || 'DemoCinema!2026');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.getByRole('link', {name: 'customer'})).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', {name: 'Chọn ghế'}).first().click();
  await expect(page.getByLabel('Họ tên')).toHaveValue('customer');
  await expect(page.getByLabel('Email')).toHaveValue('customer@cinema.test');
  await page.locator('.seat.available').first().click();
  await page.getByRole('button', {name: 'Giữ 1 ghế'}).click();
  await expect(page.getByText(/Ghế đã giữ/)).toBeVisible();
  await page.getByLabel('Số điện thoại').fill('0901234567');
  await page.getByRole('button', {name: 'Tiếp tục thanh toán'}).click();
  await page.getByRole('button', {name: 'Mô phỏng thành công'}).click();
  await expect(page.getByText(/Đặt vé thành công/)).toBeVisible();
  const code = await page.getByText('Mã đặt chỗ:').locator('strong').textContent();
  await page.getByRole('link', {name: 'customer'}).click();
  await expect(page.getByText(code, {exact: true})).toBeVisible();
});

test('booking keeps both panels inside the viewport from mobile to desktop', async ({page}) => {
  await page.setViewportSize({width: 360, height: 900});
  await page.goto('/');
  await page.getByRole('link', {name: 'Chọn ghế'}).first().click();
  await expect(page.getByRole('region', {name: 'Sơ đồ ghế'})).toBeVisible();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({width, height: 900});
    const panels = page.locator('.checkout > .panel');
    await expect(panels).toHaveCount(2);
    for (const panel of await panels.all()) {
      const bounds = await panel.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
  }
});

test('seat limit dims remaining available seats and restores them after deselection', async ({page}) => {
  await page.goto('/');
  await page.getByRole('link', {name: 'Chọn ghế'}).first().click();
  const available = page.locator('.seat.available');
  const selected = page.locator('.seat.selected');
  await expect(available.first()).toBeEnabled();
  expect(await available.count()).toBeGreaterThanOrEqual(9);
  for (let number = 0; number < 8; number++) {
    await available.first().click();
  }

  await expect(page.getByText('Đã chọn 8/8 ghế. Bạn đã đạt giới hạn tối đa.')).toBeVisible();
  await expect(selected).toHaveCount(8);
  await expect(selected.first()).toBeEnabled();
  await expect(selected.first()).toHaveCSS('opacity', '1');
  await expect(available.first()).toBeDisabled();
  await expect(available.first()).toHaveCSS('opacity', '0.35');

  await selected.first().click();
  await expect(page.getByText('Đã chọn 7/8 ghế.')).toBeVisible();
  await expect(page.getByText(/Bạn đã đạt giới hạn tối đa/)).toHaveCount(0);
  await expect(available.first()).toBeEnabled();
  await expect(available.first()).toHaveCSS('opacity', '1');
});
