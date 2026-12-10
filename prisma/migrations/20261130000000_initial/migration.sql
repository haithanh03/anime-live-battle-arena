CREATE TABLE "Checkpoint" (
  "id" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Checkpoint_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "RoundResult" (
  "id" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RoundResult_pkey" PRIMARY KEY ("id")
);
