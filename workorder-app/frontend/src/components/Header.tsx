import { useAuth } from '../auth/AuthProvider';

interface HeaderProps {
  title: string;
}

export function Header({ title }: HeaderProps) {
  const { user } = useAuth();

  return (
    <header className="bg-white/60 backdrop-blur border-b border-green-4/10 px-8 py-4 flex items-center justify-between pl-16 md:pl-8">
      <h1 className="text-xl font-semibold text-green-4">{title}</h1>
      {user && (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-green-2 flex items-center justify-center text-white text-sm font-bold">
            {user.name.charAt(0)}
          </div>
          <span className="text-sm text-green-4/70">{user.name}</span>
        </div>
      )}
    </header>
  );
}
