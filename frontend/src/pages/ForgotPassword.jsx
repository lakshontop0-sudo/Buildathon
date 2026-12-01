import { Link } from "react-router-dom";
import { ArrowRight, Info, MailQuestion } from "lucide-react";
import AuthLayout from "../components/layout/AuthLayout.jsx";

export default function ForgotPassword() {
  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Password resets run through Supabase Auth, and the reset endpoint is not exposed by the MEDTRACK API yet."
      footer={<>Remembered it? <Link to="/login" className="link">Back to sign in</Link></>}
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
          <div className="flex items-start gap-3">
            <MailQuestion size={20} className="mt-0.5 shrink-0 text-amber-600" />
            <div>
              <p className="text-sm font-semibold text-amber-900">Self-service reset is not available yet</p>
              <p className="mt-1 text-[13px] leading-relaxed text-amber-800">
                The API contract in <code className="rounded bg-white/70 px-1 py-0.5 text-[12px]">docs/API.md</code> has
                no <code className="rounded bg-white/70 px-1 py-0.5 text-[12px]">/api/auth/forgot-password</code> route.
                Rather than fake a confirmation email, this screen says so.
              </p>
            </div>
          </div>
        </div>

        <div className="card p-5">
          <p className="text-sm font-semibold text-navy-900">What to do today</p>
          <ol className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-navy-600">
            <li><span className="font-semibold text-navy-900">1.</span> Ask the project administrator to reset the account from the Supabase Auth dashboard.</li>
            <li><span className="font-semibold text-navy-900">2.</span> You will receive a recovery link by email, sent by Supabase rather than by this app.</li>
            <li><span className="font-semibold text-navy-900">3.</span> Once the backend adds the reset route, this screen becomes a normal email form with no other change.</li>
          </ol>
        </div>

        <div className="flex items-start gap-2 rounded-xl bg-navy-50 px-3.5 py-3 text-[12px] text-navy-600">
          <Info size={14} className="mt-0.5 shrink-0 text-navy-400" />
          If you are evaluating MEDTRACK, sign in with a demo account instead — creating one takes seconds.
        </div>

        <Link to="/register" className="btn-primary w-full py-3">
          Create a new account <ArrowRight size={16} />
        </Link>
      </div>
    </AuthLayout>
  );
}
