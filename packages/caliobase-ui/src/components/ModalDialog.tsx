import {
  FloatingFocusManager,
  FloatingNode,
  FloatingOverlay,
  FloatingPortal,
  useClick,
  useDismiss,
  useFloating,
  useFloatingNodeId,
  useFloatingTree,
  useInteractions,
  useRole,
} from '@floating-ui/react-dom-interactions';
import { ReactNode, RefObject } from 'react';

export function ModalDialog({
  open,
  setOpen,
  children,
  initialFocus,
  ...ariaProps
}: {
  open: boolean;
  children: ReactNode;
  setOpen: (value: boolean) => void;
  initialFocus?: RefObject<HTMLElement>;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
}) {
  const tree = useFloatingTree();
  const nodeId = useFloatingNodeId();

  const node = tree?.nodesRef.current.find((node) => node.id === nodeId);
  const prevNode = tree?.nodesRef.current.find(
    (node, i, nodes) => nodes[i + 1]?.id === nodeId
  );

  if (node && prevNode) {
    node.parentId = prevNode.id;
  }

  const { floating, context } = useFloating({
    nodeId,
    open,
    onOpenChange: setOpen,
  });

  const { getFloatingProps } = useInteractions([
    useClick(context),
    useRole(context),
    useDismiss(context, { bubbles: false, outsidePointerDown: false }),
  ]);

  return (
    <FloatingNode id={nodeId}>
      <FloatingPortal>
        {open && (
          <FloatingOverlay
            lockScroll
            className="z-20 grid grid-cols-1 place-items-center overscroll-contain bg-gray-800/80 p-3"
            onPointerEnterCapture={undefined}
            onPointerLeaveCapture={undefined}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setOpen(false);
              }
            }}
          >
            <FloatingFocusManager context={context} initialFocus={initialFocus}>
              <div
                className="grid max-w-full grid-cols-1 gap-3 rounded bg-white p-3 text-gray-800 shadow-2xl"
                {...getFloatingProps({ ref: floating, ...ariaProps })}
              >
                {children}
              </div>
            </FloatingFocusManager>
          </FloatingOverlay>
        )}
      </FloatingPortal>
    </FloatingNode>
  );
}
