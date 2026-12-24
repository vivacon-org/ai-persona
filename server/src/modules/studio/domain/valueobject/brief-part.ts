/** One clip to make in Flow. A video longer than one clip has several, made one by one and joined by the user. */
export type BriefPart = {
  seconds: number;
  pose: string; // her position in the first frame
  outfit: string;
  setting: string;
  action: string; // timeline, from 00:00 in every part
  editing: string; // one continuous shot, or the shots and where they cut
  cameraMove: string;
  sound: string; // sounds of the scene, without the music
  dialogue?: string; // left out when nobody speaks
  onScreenText?: string; // left out when there is none
};
