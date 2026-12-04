import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Кнопки-«пилюли» макета: основная — градиент акцента с цветной тенью.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[0.8125rem] font-semibold transition-[background-color,border-color,color,box-shadow,transform,filter] duration-150 focus-visible:outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50 active:translate-y-px [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-grad text-white shadow-accent hover:brightness-[1.06] hover:saturate-[1.1]",
        destructive:
          "bg-destructive-soft text-destructive hover:bg-destructive hover:text-destructive-foreground",
        outline:
          "border bg-card text-foreground shadow-xs hover:border-line-strong hover:bg-surface-hover",
        secondary:
          "bg-primary-soft text-primary-ink hover:bg-primary/15",
        ghost: "text-muted-foreground hover:bg-secondary hover:text-foreground",
        link: "rounded-md text-primary-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-[1.125rem]",
        sm: "h-8 px-3.5 text-[0.78125rem]",
        lg: "h-11 px-7 text-sm",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
