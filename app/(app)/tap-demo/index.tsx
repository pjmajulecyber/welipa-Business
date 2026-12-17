import { Redirect, useLocalSearchParams } from 'expo-router';

/** The demo now lives on the Tap to Pay screen; old links land there. */
export default function TapDemoRedirect() {
  const { amount } = useLocalSearchParams<{ amount?: string }>();
  return <Redirect href={{ pathname: '/accept/card', params: amount ? { amount } : {} }} />;
}
