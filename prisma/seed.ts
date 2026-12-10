import { PrismaClient, type Prisma } from '@prisma/client';
import { ArenaSession } from '../apps/backend/src/session';
const prisma = new PrismaClient();
try {
  const session = new ArenaSession();
  session.presets.set('Default', session.settings);
  await prisma.checkpoint.upsert({
    where: { id: 'arena' },
    update: {},
    create: {
      id: 'arena',
      data: JSON.parse(JSON.stringify(session.checkpoint())) as Prisma.InputJsonValue,
    },
  });
} finally {
  await prisma.$disconnect();
}
