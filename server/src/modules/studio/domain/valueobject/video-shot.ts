/** A few seconds of a video in which one thing happens, with everything a camera would need to film it again. */
export type VideoShot = {
  start: number; // seconds from the start of its clip
  end: number;
  cut: boolean; // starts with a cut; false: the camera keeps rolling from the shot before
  pose: string; // her position in the first frame
  action: string;
  outfit: string;
  cameraAngle: string; // height, tilt and side
  cameraDistance: string; // metres to her
  frameTop: string; // the space above her head, or where the upper edge cuts it
  frameBottom: string; // the lowest part of her body in the picture
  composition: string; // where she is in the frame
  background: string; // the environment, from near to far
  cameraMove: string;
  sound: string; // sounds of the scene, without the music
  dialogue?: string; // left out when nobody speaks
  onScreenText?: string; // left out when there is none
};
