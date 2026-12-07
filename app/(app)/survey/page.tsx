import type { Metadata } from "next";
import { Suspense } from "react";
import { SurveyForm } from "@/components/experiment/survey-form";
import { PageHeader } from "@/components/page-header";
import { CardsSkeleton } from "@/components/page-skeleton";
import { requireMembership } from "@/lib/auth/membership";
import { withUser } from "@/lib/db/client";
import { hasAnsweredSus, SUS_STATEMENTS } from "@/lib/tracking/sus";

export const metadata: Metadata = { title: "How was it?" };

const DESCRIPTION = "Ten short statements about the app. There are no right or wrong answers.";

export default function SurveyPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="How was it?" description={DESCRIPTION} />
          <CardsSkeleton cards={3} />
        </>
      }
    >
      <SurveyContent />
    </Suspense>
  );
}

async function SurveyContent() {
  const membership = await requireMembership();
  const answered = await withUser((tx) => hasAnsweredSus(tx, membership.userId));
  return (
    <>
      <PageHeader title="How was it?" description={DESCRIPTION} />
      <SurveyForm statements={[...SUS_STATEMENTS]} alreadyAnswered={answered} />
    </>
  );
}
