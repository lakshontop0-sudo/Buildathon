import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { Logo } from "../components/ui/Logo.jsx";

export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f6f8fc] px-5">
      <div className="text-center">
        <div className="mx-auto w-fit"><Logo /></div>
        <p className="mt-10 font-display text-[4rem] font-extrabold leading-none text-navy-100">404</p>
        <h1 className="mt-2 font-display text-xl font-bold text-navy-950">That page is not on the schedule</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-navy-500">
          The link may be old, or the page may not exist yet.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Link to="/app" className="btn-primary"><Compass size={15} /> Go to dashboard</Link>
          <Link to="/" className="btn-secondary">Home</Link>
        </div>
      </div>
    </div>
  );
}
