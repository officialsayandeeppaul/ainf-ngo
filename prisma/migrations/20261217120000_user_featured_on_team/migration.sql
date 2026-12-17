-- Allow super admins to feature verified members directly onto the public AINF Team section.
ALTER TABLE "User"
  ADD COLUMN "featuredOnTeam" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "User_featuredOnTeam_idx" ON "User"("featuredOnTeam");
