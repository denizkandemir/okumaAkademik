/**
 * Öğretmen hesabı açar (öğretmenler için herkese açık kayıt yoktur).
 *
 * Kullanım (server/ içinde):
 *   npm run teacher:create -- --username=ayten.k --name="Ayten Kaya"
 *
 * Geçici şifre üretir ve yalnızca bir kez yazdırır; öğretmene güvenli bir yoldan iletin.
 * `--password` yalnızca demo/seed içindir.
 */
import { parseArgs } from 'node:util';

import { loadConfig } from '../src/config.js';
import { createPrismaClient } from '../src/db.js';
import { AppError } from '../src/lib/errors.js';
import { createTeacher } from '../src/modules/teacher/create-teacher.js';

const { values } = parseArgs({
  options: {
    username: { type: 'string' },
    name: { type: 'string' },
    password: { type: 'string' },
  },
});

if (!values.username || !values.name) {
  console.error('Kullanım: npm run teacher:create -- --username=<kullanıcı> --name="<Ad Soyad>"');
  process.exit(1);
}

const prisma = createPrismaClient(loadConfig().DATABASE_URL);
try {
  const { user, password } = await createTeacher(prisma, {
    username: values.username,
    name: values.name,
    password: values.password,
  });
  console.log(`Öğretmen hesabı açıldı: ${user.name} (${user.username})`);
  if (!values.password) {
    console.log(`Geçici şifre (yalnızca şimdi gösterilir): ${password}`);
  }
} catch (error) {
  if (error instanceof AppError) {
    const details = error.fieldErrors ? Object.values(error.fieldErrors).join(' ') : error.message;
    console.error(`Hesap açılamadı: ${details}`);
    process.exitCode = 1;
  } else {
    throw error;
  }
} finally {
  await prisma.$disconnect();
}
