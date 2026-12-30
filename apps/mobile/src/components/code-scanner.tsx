import { CameraView, useCameraPermissions } from "expo-camera";
import { useState } from "react";
import { Linking, View } from "react-native";

import { log } from "@clanki/contracts/log";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";

type CodeScannerProps = {
  /** Not when the user already has a link. */
  isPrimary: boolean;
  onScan: (text: string) => void;
};

export function CodeScanner({ isPrimary, onScan }: CodeScannerProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setError(null);
    const { granted } = permission?.granted ? permission : await requestPermission();
    setIsScanning(granted);
    if (!granted) {
      setError("Clanki may not use the camera. Allow it in Settings, or paste a link instead.");
    }
  };

  if (isScanning) {
    return (
      <View style={{ gap: 12 }}>
        <CameraView
          accessibilityLabel="Camera"
          style={{ aspectRatio: 1, borderRadius: 14, overflow: "hidden" }}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onMountError={({ message }) => {
            setIsScanning(false);
            log.error(message);
            setError("Try again, or paste a link instead.");
          }}
          onBarcodeScanned={({ data }) => {
            setIsScanning(false);
            onScan(data);
          }}
        />
        <Button label="Cancel" onPress={() => setIsScanning(false)} />
      </View>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      <Button isPrimary={isPrimary} label="Scan the code" onPress={() => void start()} />
      <ErrorAlert
        title="Could not open the camera"
        error={error}
        action={
          permission?.granted === false ? (
            <Button label="Open Settings" onPress={() => void Linking.openSettings()} />
          ) : null
        }
      />
    </View>
  );
}
