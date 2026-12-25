import { createContext, useContext } from 'react';

interface ChatIdentity {
  name: string;
  focus(messageId: string): void;
}

export const ChatIdentityContext = createContext<ChatIdentity>({
  name: 'Mates',
  focus: (messageId) =>
    window.dispatchEvent(new CustomEvent('nod:focus-message', { detail: { messageId } })),
});

export const useChatIdentity = () => useContext(ChatIdentityContext);
