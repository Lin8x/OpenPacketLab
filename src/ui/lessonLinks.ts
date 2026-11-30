// Bridge from labs to the learning section, so labs don't depend on it
// directly. The learning section registers itself here when it is present.

type Opener = { has(id: string): boolean; open(id: string): void };

let impl: Opener | null = null;

export const lessonLinks = {
  register(o: Opener) {
    impl = o;
  },
  has(id: string): boolean {
    return !!impl?.has(id);
  },
  open(id: string) {
    impl?.open(id);
  },
};
