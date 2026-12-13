"use client";

import { useEffect, useRef } from "react";
import { createBackStack } from "@/lib/back-stack";

export interface BackLayer {
  active: boolean;
  close: () => void;
}

/**
 * layers must be ordered with the top-most (highest priority) layer first.
 * Android Back closes the first active layer.
 */
export function useBackStack(layers: BackLayer[]) {
  const layersRef = useRef<BackLayer[]>(layers);
  const controllerRef = useRef<ReturnType<typeof createBackStack> | null>(null);
  const depth = layers.filter((layer) => layer.active).length;

  useEffect(() => {
    layersRef.current = layers;
  });

  useEffect(() => {
    const controller = createBackStack(window.history, window, () => {
      const top = layersRef.current.find((layer) => layer.active);
      if (top) top.close();
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.sync(depth);
  }, [depth]);
}
