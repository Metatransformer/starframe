import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useRegister } from '@/lib/register'

/*
  Stock shadcn wires this to next-themes. Starframe has no theme switcher —
  light vs dark is a consequence of which register you are in, and the register
  is a property of the surface, not a user preference. So the toaster reads the
  register directly and there is one less provider in the tree.
*/
const Toaster = ({ ...props }: ToasterProps) => {
  const register = useRegister()

  return (
    <Sonner
      theme={register === 'overworld' ? 'light' : 'dark'}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
