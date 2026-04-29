import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="flex items-center justify-center min-h-[60vh] p-8">
      <div className="text-center space-y-4">
        <p className="text-6xl font-bold text-green-4/20">404</p>
        <h1 className="text-xl font-semibold text-green-4">Page Not Found</h1>
        <p className="text-sm text-green-4/60">The page you're looking for doesn't exist.</p>
        <Link
          to="/"
          className="inline-block bg-green-2 hover:bg-green-3 text-white px-5 py-2 rounded-lg text-sm font-medium transition-colors"
        >
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
