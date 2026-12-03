-- Record when the reviewed final signup list was delivered to the group.
ALTER TABLE "otlock_events" ADD COLUMN "finalListPostedAt" TIMESTAMP(3);
