/**
 * One line at the end of each run pointing to our other job Actors: the
 * hospital one for clinical searches, the all-in-one index for everything
 * else. Shown in the log and the SUMMARY record; never affects results.
 */
const CLINICAL = /\b(nurse|nursing|rn|lpn|lvn|cna|physician|hospital|clinical|medical|therapist|pharmac|radiolog|sonograph|phlebotom|surgical|paramedic|caregiver|healthcare|health care)\b/i;

export function relatedTip(titleKeywords: string[] = []): string {
  if (titleKeywords.some((k) => CLINICAL.test(k))) {
    return "For hospital roles, US Hospital & Nurse Jobs covers 115,000+ openings at 70+ large US health systems, with unit, shift, per diem and sign-on bonus filters: https://apify.com/viridian_layout_ea2/us-hospital-jobs";
  }
  return "To search 1.6M+ jobs from 16,000+ companies (Workday, Oracle and 16 more systems) in one run, try the Career Site Jobs API: https://apify.com/viridian_layout_ea2/career-site-jobs-api";
}

/** The Store has no reviews link until the first review exists, so this points to the listing. */
export const REVIEW_URL = "https://apify.com/viridian_layout_ea2/company-career-site-jobs";

/** Shown in the log and SUMMARY after every run that delivered jobs. */
export const REVIEW_ASK = `Found this useful? A short review on the Store page helps others find it: ${REVIEW_URL}`;

/** Successful runs (per user account) after which the status message leads with the review request. */
export const REVIEW_MILESTONES = [3, 10, 30];

/**
 * The run's status message. On a user's 3rd, 10th and 30th successful run it
 * leads with a specific review request; every other run just reports the count,
 * so the request isn't repeated until people stop seeing it.
 */
export function finishMessage(jobs: number, successfulRuns: number): string {
  if (!REVIEW_MILESTONES.includes(successfulRuns)) return `${jobs} jobs delivered.`;
  return (
    `${jobs} jobs delivered. That's ${successfulRuns} successful runs with this Actor. ` +
    `If it saves you time, a one-line review on the Store page is the biggest help a small developer can get: ${REVIEW_URL}`
  );
}
