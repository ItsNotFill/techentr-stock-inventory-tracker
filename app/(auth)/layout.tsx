import Link from "next/link";
import { StoqLogo } from "@/components/brand/stoq-logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        {/* The logo links home; its image gives the link its name, "StoQ". */}
        <Link
          href="/"
          className="mx-auto mb-6 flex w-fit cursor-pointer items-center justify-center rounded-lg p-3 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <StoqLogo width={176} preload />
        </Link>
        {children}
      </div>
    </main>
  );
}
