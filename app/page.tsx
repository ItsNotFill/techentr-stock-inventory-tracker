import Link from "next/link";
import { StoqLogo } from "@/components/brand/stoq-logo";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-12 text-center">
      {/* The logo carries the name on screen; the h1 names the product for screen readers and search. */}
      <StoqLogo width={192} preload className="my-2" />
      <div className="flex max-w-md flex-col gap-3">
        <h1 className="sr-only">StoQ</h1>
        <p className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl">Stock control for restaurants</p>
        <p className="text-base text-muted-foreground md:text-lg">
          Know what your kitchen should have in stock from what it sold, and see the unexplained usage in euros.
        </p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
        <Button asChild size="lg">
          <Link href="/login">Log in</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/sign-up">Create an account</Link>
        </Button>
      </div>
    </main>
  );
}
