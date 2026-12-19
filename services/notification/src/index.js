import {dbConnect,secret} from '@cinema/shared/server';
import {migrateNotifications,buildNotificationApp} from './notification-service.js';
secret('SERVICE_API_KEY');
const db=dbConnect();await migrateNotifications(db);
buildNotificationApp(db).listen(Number(process.env.PORT||3002),'0.0.0.0');
